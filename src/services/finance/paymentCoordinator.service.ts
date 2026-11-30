import crypto from "crypto";
import { prisma } from "../../lib/prisma";
import {
  Invoice,
  InvoiceStatus,
  Payment,
  PaymentEventSource,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import {
  toMoney,
  toDecimal,
  isGreaterThan,
  isLessThan,
  isZero,
  isEqual,
  serializeMoney,
  subMoney,
  addMoney,
  MoneyInput,
} from "../../shared/utils/money";
import {
  calculateOutstandingBalance,
  deriveInvoiceStatus,
} from "./invoiceService";
import { AppError } from "../../shared/error";
import { scrubSensitiveMetadata } from "../../shared/utils/metadataScrubber";

export interface SettlePaymentInput {
  paymentId: string;
  organizationId?: string;
  razorpayPaymentId?: string | null;
  signature?: string | null;
  method?: PaymentMethod;
  paidAt?: Date;
  source: PaymentEventSource;
  message?: string;
  metadata?: Record<string, any>;
  expectedAmount?: MoneyInput;
}

export interface SettlementResult {
  payment: Payment;
  invoice: Invoice;
  amountPaid: number;
  balanceDue: number | null;
  isFullyPaid: boolean;
  isPartiallyPaid: boolean;
  invoiceStatus: InvoiceStatus;
  alreadySettled: boolean;
}

export interface ProcessRefundInput {
  paymentId: string;
  organizationId?: string;
  amount?: MoneyInput;
  reason?: string;
  source: PaymentEventSource;
  refundId?: string; // Canonical provider refund ID (e.g. rfnd_xxx) or client idempotency key
  metadata?: Record<string, any>;
}

export interface RefundResult {
  payment: Payment;
  invoice: Invoice;
  refundedAmount: number;
  cumulativeRefundedAmount: number;
  remainingRefundableAmount: number;
  amountPaid: number;
  balanceDue: number | null;
  isFullyPaid: boolean;
  isPartiallyPaid: boolean;
  invoiceStatus: InvoiceStatus;
  alreadyProcessed: boolean;
}

export interface RecordManualPaymentInput {
  invoiceId: string;
  organizationId: string;
  amount: number;
  method?: "CASH" | "BANK_TRANSFER" | "CHEQUE" | "OTHER";
  reference?: string;
  idempotencyKey?: string;
  paidAt?: Date;
  notes?: string;
  userId?: string;
}

/**
 * Validates whether a requested payment amount can be accepted without causing an overpayment.
 * Throws AppError.badRequest if invoice is already paid or amount exceeds outstanding balance.
 */
export async function validatePaymentAmount(
  invoiceId: string,
  requestedAmount: number,
  organizationId: string,
  txClient?: Prisma.TransactionClient
): Promise<{
  invoice: Invoice;
  balanceDue: number | null;
  balanceDueDecimal: Prisma.Decimal | null;
}> {
  const client = txClient || prisma;

  if (typeof requestedAmount !== "number" || !Number.isFinite(requestedAmount) || requestedAmount <= 0) {
    throw AppError.badRequest("Payment amount must be a positive number.");
  }

  const invoice = await client.invoice.findFirst({
    where: {
      id: invoiceId,
      organizationId,
    },
    include: {
      payments: {
        where: {
          status: PaymentStatus.PAID,
        },
      },
    },
  });

  if (!invoice) {
    throw AppError.notFound("Invoice not found.");
  }

  if (invoice.status === InvoiceStatus.PAID) {
    throw AppError.badRequest("Invoice has already been paid in full.");
  }

  if (invoice.totalAmount === null || invoice.totalAmount === undefined) {
    throw AppError.badRequest(
      "Invoice total amount is unverified or missing. Payment cannot be initiated until invoice totals are audited."
    );
  }

  // Calculate true outstanding balance across settled PAID payments, accounting for any prior refunds
  const paymentIds = invoice.payments.map((p) => p.id);
  const events = typeof (client.paymentEvent as any)?.findMany === "function"
    ? (await client.paymentEvent.findMany({ where: { paymentId: { in: paymentIds } } })) || []
    : [];
  const refundMap = new Map<string, Prisma.Decimal>();
  for (const evt of events) {
    const em = evt.metadata as Record<string, any> | null;
    if (em && em.refundAmount !== undefined && em.refundAmount !== null) {
      const cur = refundMap.get(evt.paymentId) || new Prisma.Decimal(0);
      refundMap.set(evt.paymentId, cur.add(toMoney(em.refundAmount)));
    }
  }

  const balanceInfo = calculateOutstandingBalance(
    invoice.totalAmount,
    invoice.payments.map((p) => {
      if (p.status === PaymentStatus.REFUNDED) return { amount: 0, status: PaymentStatus.REFUNDED };
      const pRef = refundMap.get(p.id) || new Prisma.Decimal(0);
      const net = toMoney(p.amount).sub(pRef);
      return {
        amount: Number(isLessThan(net, 0) ? 0 : net),
        status: p.status,
      };
    })
  );

  if (balanceInfo.balanceDueDecimal === null || isZero(balanceInfo.balanceDueDecimal)) {
    throw AppError.badRequest("Invoice has no outstanding balance due.");
  }

  const requestedDec = toMoney(requestedAmount);

  // Overpayment Prevention: Amount cannot exceed balance due
  if (isGreaterThan(requestedDec, balanceInfo.balanceDueDecimal)) {
    throw AppError.badRequest(
      `Requested payment amount (₹${requestedDec.toFixed(2)}) exceeds outstanding balance of ₹${balanceInfo.balanceDueDecimal.toFixed(2)}. Overpayment is not permitted.`
    );
  }

  return {
    invoice,
    balanceDue: balanceInfo.balanceDue,
    balanceDueDecimal: balanceInfo.balanceDueDecimal,
  };
}

/**
 * Atomically settles a payment, recalculates the parent invoice financial balance,
 * updates Invoice.paidAmount and Invoice.balanceDue, derives consistent Invoice.status,
 * and records an immutable PaymentEvent audit log.
 */
export async function settlePayment(
  input: SettlePaymentInput,
  externalTx?: Prisma.TransactionClient
): Promise<SettlementResult> {
  const executeInTx = async (tx: Prisma.TransactionClient): Promise<SettlementResult> => {
    // 1. Fetch payment with parent invoice
    let payment = await (typeof (tx.payment as any).findUnique === "function"
      ? tx.payment.findUnique({
          where: { id: input.paymentId },
          include: { invoice: true },
        })
      : null);

    if (!payment && typeof (tx.payment as any).findFirst === "function") {
      payment = await tx.payment.findFirst({
        where: { id: input.paymentId },
        include: { invoice: true },
      });
    }

    if (!payment) {
      throw AppError.notFound("Payment record not found.");
    }

    let invoice = (payment as any).invoice;
    if (!invoice && typeof (tx.invoice as any)?.findUnique === "function") {
      invoice = await tx.invoice.findUnique({ where: { id: payment.invoiceId } });
    }
    if (!invoice && typeof (tx.invoice as any)?.findFirst === "function") {
      invoice = await tx.invoice.findFirst({ where: { id: payment.invoiceId } });
    }
    if (invoice) {
      (payment as any).invoice = invoice;
    }

    // Organization-level isolation check
    if (input.organizationId && payment.invoice?.organizationId && payment.invoice.organizationId !== input.organizationId) {
      throw AppError.forbidden("Access denied: Payment belongs to a different organization.");
    }

    // 2. Idempotency & Duplicate Check
    if (payment.status === PaymentStatus.PAID) {
      if (
        input.razorpayPaymentId &&
        payment.razorpayPaymentId &&
        payment.razorpayPaymentId !== input.razorpayPaymentId
      ) {
        throw AppError.conflict("Payment was already verified with a different payment ID.");
      }

      // Already settled! Return current synchronized state cleanly
      return {
        payment,
        invoice: payment.invoice,
        amountPaid: Number(payment.invoice.paidAmount),
        balanceDue: payment.invoice.balanceDue !== null ? Number(payment.invoice.balanceDue) : null,
        invoiceStatus: payment.invoice.status,
        isFullyPaid: payment.invoice.status === InvoiceStatus.PAID,
        isPartiallyPaid: payment.invoice.status === InvoiceStatus.PARTIALLY_PAID,
        alreadySettled: true,
      };
    }

    // 3. State Transition Validation
    const allowedPriorStatuses: PaymentStatus[] = [
      PaymentStatus.CREATED,
      PaymentStatus.PENDING,
      PaymentStatus.AUTHORIZED,
      PaymentStatus.EXPIRED,
    ];

    if (!allowedPriorStatuses.includes(payment.status)) {
      throw AppError.badRequest(
        `Cannot settle payment with status ${payment.status}. Payment is not in a payable state.`
      );
    }

    // 4. Overpayment Guard during settlement
    if (payment.invoice?.totalAmount !== null && payment.invoice?.totalAmount !== undefined) {
      const otherSettledPayments = await tx.payment.findMany({
        where: {
          invoiceId: payment.invoiceId,
          status: PaymentStatus.PAID,
          id: { not: payment.id },
        },
      });

      const priorBalance = calculateOutstandingBalance(
        payment.invoice.totalAmount,
        (Array.isArray(otherSettledPayments) ? otherSettledPayments : []).map((p) => ({ amount: p.amount, status: p.status }))
      );

      if (priorBalance.balanceDueDecimal !== null) {
        const paymentDec = toMoney(payment.amount);
        if (isGreaterThan(paymentDec, priorBalance.balanceDueDecimal)) {
          throw AppError.badRequest(
            `Payment amount (₹${paymentDec.toFixed(2)}) exceeds remaining invoice balance of ₹${priorBalance.balanceDueDecimal.toFixed(2)}.`
          );
        }
      }
    }

    // 5. Update payment with optimistic concurrency protection
    let updatedPayment: Payment;
    if (typeof (tx.payment as any).updateMany === "function") {
      const updateResult = await tx.payment.updateMany({
        where: {
          id: payment.id,
          status: payment.status, // Ensures status has not changed concurrently
        },
        data: {
          status: PaymentStatus.PAID,
          razorpayPaymentId: input.razorpayPaymentId ?? payment.razorpayPaymentId,
          signature: input.signature ?? payment.signature,
          method: input.method ?? payment.method,
          paidAt: input.paidAt ?? new Date(),
          lastCheckedAt: new Date(),
          paymentAttempts: { increment: 1 },
          failureReason: null,
          webhookReceived: input.source === PaymentEventSource.WEBHOOK ? true : payment.webhookReceived,
        },
      });

      if (updateResult.count === 0) {
        // Payment was updated concurrently by another thread/request
        const rechecked = await tx.payment.findUnique({
          where: { id: payment.id },
          include: { invoice: true },
        });

        if (rechecked && rechecked.status === PaymentStatus.PAID) {
          return {
            payment: rechecked,
            invoice: rechecked.invoice,
            amountPaid: Number(rechecked.invoice.paidAmount),
            balanceDue: rechecked.invoice.balanceDue !== null ? Number(rechecked.invoice.balanceDue) : null,
            invoiceStatus: rechecked.invoice.status,
            isFullyPaid: rechecked.invoice.status === InvoiceStatus.PAID,
            isPartiallyPaid: rechecked.invoice.status === InvoiceStatus.PARTIALLY_PAID,
            alreadySettled: true,
          };
        }

        throw AppError.conflict("Payment was concurrently updated by another operation; please retry.");
      }

      updatedPayment = typeof (tx.payment as any).findUniqueOrThrow === "function"
        ? await tx.payment.findUniqueOrThrow({ where: { id: payment.id } })
        : (await tx.payment.findUnique({ where: { id: payment.id } }))!;
    } else {
      updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.PAID,
          razorpayPaymentId: input.razorpayPaymentId ?? payment.razorpayPaymentId,
          signature: input.signature ?? payment.signature,
          method: input.method ?? payment.method,
          paidAt: input.paidAt ?? new Date(),
          lastCheckedAt: new Date(),
          failureReason: null,
        },
      });
    }

    // 6. Record immutable PaymentEvent
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        previousStatus: payment.status,
        status: PaymentStatus.PAID,
        source: input.source,
        message: input.message || "Payment settled successfully",
        metadata: input.metadata || {},
      },
    });

    // 7. Recalculate and update parent Invoice totals, accounting for any prior partial refunds
    const rawPayments = typeof (tx.payment as any).findMany === "function"
      ? await tx.payment.findMany({ where: { invoiceId: payment.invoiceId } })
      : [];
    const allInvoicePayments = Array.isArray(rawPayments) && rawPayments.length > 0
      ? rawPayments
      : [updatedPayment];

    const allPaymentIds = allInvoicePayments.map((p: any) => p.id);
    const allEvents = typeof (tx.paymentEvent as any).findMany === "function"
      ? (await tx.paymentEvent.findMany({ where: { paymentId: { in: allPaymentIds } } })) || []
      : [];
    const refundMap = new Map<string, Prisma.Decimal>();
    for (const evt of allEvents) {
      const em = evt.metadata as Record<string, any> | null;
      if (em && em.refundAmount !== undefined && em.refundAmount !== null) {
        const cur = refundMap.get(evt.paymentId) || new Prisma.Decimal(0);
        refundMap.set(evt.paymentId, cur.add(toMoney(em.refundAmount)));
      }
    }

    const invoiceTotal = payment.invoice?.totalAmount ?? null;
    const balanceInfo = calculateOutstandingBalance(
      invoiceTotal,
      allInvoicePayments.map((p: any) => {
        if (p.status === PaymentStatus.REFUNDED) return { amount: 0, status: PaymentStatus.REFUNDED };
        const pRef = refundMap.get(p.id) || new Prisma.Decimal(0);
        const net = toMoney(p.amount).sub(pRef);
        return {
          amount: Number(isLessThan(net, 0) ? 0 : net),
          status: p.status,
        };
      })
    );

    const newInvoiceStatus = deriveInvoiceStatus({
      totalAmount: invoiceTotal,
      amountPaid: balanceInfo.amountPaidDecimal,
      dueDate: payment.invoice?.dueDate,
      currentStatus: payment.invoice?.status ?? InvoiceStatus.SENT,
      supportsPartialPaidEnum: true,
    });

    const updatedInvoice = await tx.invoice.update({
      where: { id: payment.invoiceId },
      data: {
        paidAmount: balanceInfo.amountPaidDecimal,
        balanceDue: balanceInfo.balanceDueDecimal,
        status: newInvoiceStatus as InvoiceStatus,
      },
    });

    return {
      payment: updatedPayment,
      invoice: updatedInvoice,
      amountPaid: balanceInfo.amountPaid,
      balanceDue: balanceInfo.balanceDue,
      isFullyPaid: balanceInfo.isFullyPaid,
      isPartiallyPaid: balanceInfo.isPartiallyPaid,
      invoiceStatus: newInvoiceStatus as InvoiceStatus,
      alreadySettled: false,
    };
  };

  if (externalTx) {
    return executeInTx(externalTx);
  }
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Atomically processes a payment refund, deducts the refunded amount from settled funds,
 * restores the invoice balanceDue, transitions the invoice status, and records an audit event.
 */
export async function processRefund(
  input: ProcessRefundInput,
  externalTx?: Prisma.TransactionClient
): Promise<RefundResult> {
  const executeInTx = async (tx: Prisma.TransactionClient): Promise<RefundResult> => {
    let payment = await (typeof (tx.payment as any).findUnique === "function"
      ? tx.payment.findUnique({
          where: { id: input.paymentId },
          include: { invoice: true },
        })
      : null);

    if (!payment && typeof (tx.payment as any).findFirst === "function") {
      payment = await tx.payment.findFirst({
        where: { id: input.paymentId },
        include: { invoice: true },
      });
    }

    if (!payment) {
      throw AppError.notFound("Payment record not found.");
    }

    let invoice = (payment as any).invoice;
    if (!invoice && typeof (tx.invoice as any)?.findUnique === "function") {
      invoice = await tx.invoice.findUnique({ where: { id: payment.invoiceId } });
    }
    if (!invoice && typeof (tx.invoice as any)?.findFirst === "function") {
      invoice = await tx.invoice.findFirst({ where: { id: payment.invoiceId } });
    }
    if (invoice) {
      (payment as any).invoice = invoice;
    }

    if (input.organizationId && payment.invoice?.organizationId && payment.invoice.organizationId !== input.organizationId) {
      throw AppError.forbidden("Access denied: Payment belongs to a different organization.");
    }

    if (payment.status !== PaymentStatus.PAID) {
      throw AppError.badRequest(
        `Cannot refund payment with status ${payment.status}. Only settled PAID payments can be refunded.`
      );
    }

    const canonicalRefundId = input.refundId || input.metadata?.razorpayRefundId || input.metadata?.refundId;

    // Fetch existing events to audit prior refunds and verify idempotency
    const existingEvents: any[] = typeof (tx.paymentEvent as any).findMany === "function"
      ? (await tx.paymentEvent.findMany({ where: { paymentId: payment.id } })) || []
      : [];

    // 1. Idempotency Check: if this canonical refund was already recorded, return immediately without applying it twice
    if (canonicalRefundId) {
      const priorDuplicateEvent = existingEvents.find((evt: any) => {
        const meta = evt.metadata as Record<string, any> | null;
        return meta && (meta.refundId === canonicalRefundId || meta.razorpayRefundId === canonicalRefundId);
      });

      if (priorDuplicateEvent) {
        const meta = priorDuplicateEvent.metadata as Record<string, any>;
        const rawPayments = typeof (tx.payment as any).findMany === "function"
          ? (await tx.payment.findMany({ where: { invoiceId: payment.invoiceId } })) || []
          : [payment];
        const allInvoicePayments = Array.isArray(rawPayments) && rawPayments.length > 0 ? rawPayments : [payment];

        const allPaymentIds = allInvoicePayments.map((p: any) => p.id);
        const allEvents = typeof (tx.paymentEvent as any).findMany === "function"
          ? (await tx.paymentEvent.findMany({ where: { paymentId: { in: allPaymentIds } } })) || []
          : [];
        const refundMap = new Map<string, Prisma.Decimal>();
        for (const evt of allEvents) {
          const em = evt.metadata as Record<string, any> | null;
          if (em && em.refundAmount !== undefined && em.refundAmount !== null) {
            const cur = refundMap.get(evt.paymentId) || new Prisma.Decimal(0);
            refundMap.set(evt.paymentId, cur.add(toMoney(em.refundAmount)));
          }
        }

        const invoiceTotal = payment.invoice?.totalAmount ?? null;
        const balanceInfo = calculateOutstandingBalance(
          invoiceTotal,
          allInvoicePayments.map((p: any) => {
            if (p.status === PaymentStatus.REFUNDED) return { amount: 0, status: PaymentStatus.REFUNDED };
            const pRef = refundMap.get(p.id) || new Prisma.Decimal(0);
            const net = toMoney(p.amount).sub(pRef);
            return {
              amount: Number(isLessThan(net, 0) ? 0 : net),
              status: p.status,
            };
          })
        );

        return {
          payment,
          invoice: payment.invoice,
          refundedAmount: Number(meta.refundAmount || input.amount || 0),
          cumulativeRefundedAmount: Number(meta.cumulativeRefundedAmount || meta.refundAmount || 0),
          remainingRefundableAmount: Number(meta.remainingRefundableAmount || 0),
          amountPaid: balanceInfo.amountPaid,
          balanceDue: balanceInfo.balanceDue,
          isFullyPaid: balanceInfo.isFullyPaid,
          isPartiallyPaid: balanceInfo.isPartiallyPaid,
          invoiceStatus: payment.invoice?.status as InvoiceStatus,
          alreadyProcessed: true,
        };
      }

      // 2. Concurrency Mutual Exclusion Lock via unique constraint on paymentWebhookEvent
      if (typeof (tx as any).paymentWebhookEvent?.create === "function") {
        try {
          await (tx as any).paymentWebhookEvent.create({
            data: {
              razorpayEventId: `lock_refund_${canonicalRefundId}`,
              eventType: "refund.lock",
            },
          });
        } catch (lockErr: any) {
          if (lockErr?.code === "P2002") {
            // Another concurrent transaction is already processing this exact refund!
            const recheckedPayment = await (tx.payment.findUnique
              ? tx.payment.findUnique({ where: { id: payment.id }, include: { invoice: true } })
              : tx.payment.findFirst({ where: { id: payment.id }, include: { invoice: true } }));
            const inv = recheckedPayment?.invoice || payment.invoice;
            const bal = calculateOutstandingBalance(inv?.totalAmount, [{ amount: recheckedPayment?.amount || 0, status: recheckedPayment?.status || "PAID" }]);
            return {
              payment: recheckedPayment || payment,
              invoice: inv,
              refundedAmount: Number(input.amount || 0),
              cumulativeRefundedAmount: 0,
              remainingRefundableAmount: 0,
              amountPaid: bal.amountPaid,
              balanceDue: bal.balanceDue,
              isFullyPaid: bal.isFullyPaid,
              isPartiallyPaid: bal.isPartiallyPaid,
              invoiceStatus: inv?.status as InvoiceStatus,
              alreadyProcessed: true,
            };
          }
        }
      }
    }

    // 3. Calculate cumulative prior refunds from existing payment events
    let cumulativePriorRefundsDec = new Prisma.Decimal(0);
    for (const evt of existingEvents) {
      const meta = evt.metadata as Record<string, any> | null;
      if (meta && meta.refundAmount !== undefined && meta.refundAmount !== null) {
        cumulativePriorRefundsDec = cumulativePriorRefundsDec.add(toMoney(meta.refundAmount));
      }
    }

    const originalPaymentAmountDec = toMoney(payment.amount);
    const remainingRefundableDec = originalPaymentAmountDec.sub(cumulativePriorRefundsDec);

    if (isLessThan(remainingRefundableDec, 0) || isZero(remainingRefundableDec)) {
      throw AppError.badRequest("Payment has already been fully refunded. No refundable balance remains.");
    }

    const requestedRefundDec = input.amount !== undefined ? toMoney(input.amount) : remainingRefundableDec;

    if (isLessThan(requestedRefundDec, 0) || isZero(requestedRefundDec)) {
      throw AppError.badRequest("Refund amount must be greater than zero.");
    }

    if (isGreaterThan(requestedRefundDec, remainingRefundableDec)) {
      throw AppError.badRequest(
        `Refund amount (₹${requestedRefundDec.toFixed(2)}) cannot exceed the refundable payment amount of ₹${remainingRefundableDec.toFixed(2)} (original payment: ₹${originalPaymentAmountDec.toFixed(2)}, previously refunded: ₹${cumulativePriorRefundsDec.toFixed(2)}).`
      );
    }

    const newCumulativeRefundsDec = cumulativePriorRefundsDec.add(requestedRefundDec);
    const isFullRefund = isEqual(newCumulativeRefundsDec, originalPaymentAmountDec);

    // 4. Update payment: PRESERVE payment.amount!
    let updatedPayment: Payment;
    if (isFullRefund) {
      updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.REFUNDED,
          lastCheckedAt: new Date(),
        },
      });
    } else {
      // Partial refund: status remains PAID, original payment.amount is strictly preserved
      updatedPayment = await tx.payment.update({
        where: { id: payment.id },
        data: {
          lastCheckedAt: new Date(),
        },
      });
    }

    // 5. Record immutable PaymentEvent with audit history
    await tx.paymentEvent.create({
      data: {
        paymentId: payment.id,
        previousStatus: payment.status,
        status: isFullRefund ? PaymentStatus.REFUNDED : PaymentStatus.PAID,
        source: input.source,
        message: input.reason || (isFullRefund ? "Payment fully refunded" : "Partial payment refund processed"),
        metadata: {
          refundId: canonicalRefundId,
          refundAmount: serializeMoney(requestedRefundDec),
          originalPaymentAmount: payment.amount,
          priorRefundedAmount: serializeMoney(cumulativePriorRefundsDec),
          cumulativeRefundedAmount: serializeMoney(newCumulativeRefundsDec),
          remainingRefundableAmount: serializeMoney(originalPaymentAmountDec.sub(newCumulativeRefundsDec)),
          isFullRefund,
          reason: input.reason,
          ...input.metadata,
        },
      },
    });

    // 6. Recalculate and update parent Invoice totals, accounting for all refunds across all invoice payments
    const rawPayments = typeof (tx.payment as any).findMany === "function"
      ? await tx.payment.findMany({ where: { invoiceId: payment.invoiceId } })
      : [];
    const allInvoicePayments = Array.isArray(rawPayments) && rawPayments.length > 0 ? rawPayments : [updatedPayment];

    const allPaymentIds = allInvoicePayments.map((p: any) => p.id);
    const allEvents = typeof (tx.paymentEvent as any).findMany === "function"
      ? (await tx.paymentEvent.findMany({ where: { paymentId: { in: allPaymentIds } } })) || []
      : [];

    const refundMap = new Map<string, Prisma.Decimal>();
    for (const evt of allEvents) {
      const em = evt.metadata as Record<string, any> | null;
      if (em && em.refundAmount !== undefined && em.refundAmount !== null) {
        const cur = refundMap.get(evt.paymentId) || new Prisma.Decimal(0);
        refundMap.set(evt.paymentId, cur.add(toMoney(em.refundAmount)));
      }
    }

    const invoiceTotal = payment.invoice?.totalAmount ?? null;
    const balanceInfo = calculateOutstandingBalance(
      invoiceTotal,
      allInvoicePayments.map((p: any) => {
        if (p.status === PaymentStatus.REFUNDED) return { amount: 0, status: PaymentStatus.REFUNDED };
        const pRef = refundMap.get(p.id) || new Prisma.Decimal(0);
        const net = toMoney(p.amount).sub(pRef);
        return {
          amount: Number(isLessThan(net, 0) ? 0 : net),
          status: p.status,
        };
      })
    );

    const newInvoiceStatus = deriveInvoiceStatus({
      totalAmount: invoiceTotal,
      amountPaid: balanceInfo.amountPaidDecimal,
      dueDate: payment.invoice?.dueDate,
      currentStatus: payment.invoice?.status ?? InvoiceStatus.SENT,
      supportsPartialPaidEnum: true,
    });

    const updatedInvoice = await tx.invoice.update({
      where: { id: payment.invoiceId },
      data: {
        paidAmount: balanceInfo.amountPaidDecimal,
        balanceDue: balanceInfo.balanceDueDecimal,
        status: newInvoiceStatus as InvoiceStatus,
      },
    });

    return {
      payment: updatedPayment,
      invoice: updatedInvoice,
      refundedAmount: serializeMoney(requestedRefundDec) ?? 0,
      cumulativeRefundedAmount: serializeMoney(newCumulativeRefundsDec) ?? 0,
      remainingRefundableAmount: serializeMoney(originalPaymentAmountDec.sub(newCumulativeRefundsDec)) ?? 0,
      amountPaid: balanceInfo.amountPaid,
      balanceDue: balanceInfo.balanceDue,
      isFullyPaid: balanceInfo.isFullyPaid,
      isPartiallyPaid: balanceInfo.isPartiallyPaid,
      invoiceStatus: newInvoiceStatus as InvoiceStatus,
      alreadyProcessed: false,
    };
  };

  if (externalTx) {
    return executeInTx(externalTx);
  }
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Records an offline manual payment (Cash, Bank Transfer, Cheque) against an invoice
 * and settles it atomically.
 * Enforces database-backed idempotency, client-supplied idempotency key support,
 * payload parity validation, and outside-transaction P2002 race resolution.
 */
export async function recordManualPayment(
  input: RecordManualPaymentInput
): Promise<SettlementResult> {
  if (typeof input.amount !== "number" || !Number.isFinite(input.amount) || input.amount <= 0) {
    throw AppError.badRequest("Payment amount must be a positive number.");
  }
  if (!input.organizationId) {
    throw AppError.badRequest("organizationId is required.");
  }
  if (!input.invoiceId) {
    throw AppError.badRequest("invoiceId is required.");
  }

  // Derive namespaced idempotency key:
  // 1. Client-supplied idempotency key takes precedence (e.g. for cash retry safety)
  // 2. Otherwise external reference if provided (e.g. bank transfer/cheque reference)
  // 3. Otherwise null (unreferenced cash payments can be made repeatedly up to balanceDue)
  const trimmedKey = input.idempotencyKey?.trim();
  const trimmedRef = input.reference?.trim();
  let namespacedKey: string | null = null;

  if (trimmedKey) {
    namespacedKey = `${input.organizationId}:manual_pay:${trimmedKey}`;
  } else if (trimmedRef) {
    namespacedKey = `${input.organizationId}:manual_pay:inv_${input.invoiceId}:ref_${trimmedRef}`;
  }

  // Helper to validate payload parity on existing record
  const validateParity = (existing: any) => {
    const existingOrgId = existing.invoice?.organizationId || existing.organizationId;
    if (existingOrgId && existingOrgId !== input.organizationId) {
      throw AppError.forbidden("Access denied: Payment belongs to another organization.");
    }
    if (existing.invoiceId && existing.invoiceId !== input.invoiceId) {
      throw AppError.conflict("Idempotency conflict: Key was already used for a different invoice.");
    }
    const diff = Math.abs(Number(existing.amount) - Number(input.amount));
    if (diff > 0.001) {
      throw AppError.conflict(
        `Idempotency conflict: Payment amount (₹${input.amount}) does not match previously recorded amount (₹${existing.amount}) for this transaction.`
      );
    }
  };

  // 1. Pre-transaction idempotency check
  if (namespacedKey) {
    const existing = await (prisma.payment.findFirst
      ? prisma.payment.findFirst({
          where: { idempotencyKey: namespacedKey },
          include: { invoice: true },
        })
      : null);

    if (existing && existing.idempotencyKey === namespacedKey) {
      validateParity(existing);
      const inv = existing.invoice;
      return {
        payment: existing,
        invoice: inv,
        amountPaid: inv?.paidAmount !== null && inv?.paidAmount !== undefined ? Number(inv.paidAmount) : Number(existing.amount),
        balanceDue: inv?.balanceDue !== null && inv?.balanceDue !== undefined ? Number(inv.balanceDue) : null,
        isFullyPaid: inv?.status === InvoiceStatus.PAID,
        isPartiallyPaid: inv?.status === InvoiceStatus.PARTIALLY_PAID,
        invoiceStatus: (inv?.status || InvoiceStatus.PAID) as InvoiceStatus,
        alreadySettled: true,
      };
    }
  }

  const runner = async (tx: Prisma.TransactionClient) => {
    // 2. Intra-transaction check (in case payment committed concurrently)
    if (namespacedKey) {
      const existingInTx = await (tx.payment.findFirst
        ? tx.payment.findFirst({
            where: { idempotencyKey: namespacedKey },
            include: { invoice: true },
          })
        : null);

      if (existingInTx && existingInTx.idempotencyKey === namespacedKey) {
        validateParity(existingInTx);
        const inv = existingInTx.invoice;
        return {
          payment: existingInTx,
          invoice: inv,
          amountPaid: inv?.paidAmount !== null && inv?.paidAmount !== undefined ? Number(inv.paidAmount) : Number(existingInTx.amount),
          balanceDue: inv?.balanceDue !== null && inv?.balanceDue !== undefined ? Number(inv.balanceDue) : null,
          isFullyPaid: inv?.status === InvoiceStatus.PAID,
          isPartiallyPaid: inv?.status === InvoiceStatus.PARTIALLY_PAID,
          invoiceStatus: (inv?.status || InvoiceStatus.PAID) as InvoiceStatus,
          alreadySettled: true,
        };
      }
    }

    // 3. Validate invoice and overpayment guard
    const { invoice } = await validatePaymentAmount(
      input.invoiceId,
      input.amount,
      input.organizationId,
      tx
    );

    // 4. Generate unique order and payment references
    const uniqueSuffix = crypto.randomBytes(6).toString("hex");
    const manualOrderId = `manual_order_${Date.now()}_${uniqueSuffix}`;

    // 5. Create payment record with database-enforced idempotencyKey
    const payment = await tx.payment.create({
      data: {
        invoiceId: invoice.id,
        idempotencyKey: namespacedKey,
        razorpayOrderId: namespacedKey ?? manualOrderId,
        razorpayPaymentId: trimmedRef || null,
        amount: input.amount,
        currency: "INR",
        method: PaymentMethod.RAZORPAY, // Base method enum; offline details stored in metadata
        status: PaymentStatus.CREATED,
      },
    });

    // 6. Settle payment atomically
    const settlement = await settlePayment(
      {
        paymentId: payment.id,
        organizationId: input.organizationId,
        source: PaymentEventSource.API,
        paidAt: input.paidAt || new Date(),
        message: input.notes || `Manual payment recorded via ${input.method || "OFFLINE"}`,
        metadata: {
          offlineMethod: input.method || "OFFLINE",
          reference: trimmedRef || null,
          idempotencyKey: namespacedKey,
          recordedByUserId: input.userId,
          notes: input.notes,
        },
      },
      tx
    );

    // 7. Emit immutable AuditLog record for the invoice mutation
    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: input.userId || null,
          organizationId: input.organizationId,
          action: "INVOICE_PAYMENT_RECORDED",
          metadata: scrubSensitiveMetadata({
            entityType: "Invoice",
            entityId: invoice.id,
            invoiceId: invoice.id,
            paymentId: payment.id,
            amount: input.amount,
            method: input.method || "OFFLINE",
            reference: trimmedRef || null,
            idempotencyKey: namespacedKey,
            amountPaidAfter: settlement.amountPaid,
            balanceDueAfter: settlement.balanceDue,
            invoiceStatus: settlement.invoiceStatus,
          }),
        },
      });
    }

    return settlement;
  };

  // 8. Execute transaction with outside-transaction P2002 race resolution
  try {
    if (typeof (prisma as any).$transaction === "function") {
      return await prisma.$transaction(runner);
    }
    return await runner(prisma as any);
  } catch (err: any) {
    if (
      namespacedKey &&
      (err?.code === "P2002" ||
        err?.message?.includes("idempotencyKey") ||
        err?.message?.includes("Unique constraint"))
    ) {
      // Database transaction aborted due to concurrent duplicate insert.
      // Resolve existing payment using a fresh query OUTSIDE the failed transaction:
      const freshPayment = await (prisma.payment.findFirst
        ? prisma.payment.findFirst({
            where: { idempotencyKey: namespacedKey },
            include: { invoice: true },
          })
        : null);

      if (freshPayment && freshPayment.idempotencyKey === namespacedKey) {
        validateParity(freshPayment);
        const inv = freshPayment.invoice;
        return {
          payment: freshPayment,
          invoice: inv,
          amountPaid: inv?.paidAmount !== null && inv?.paidAmount !== undefined ? Number(inv.paidAmount) : Number(freshPayment.amount),
          balanceDue: inv?.balanceDue !== null && inv?.balanceDue !== undefined ? Number(inv.balanceDue) : null,
          isFullyPaid: inv?.status === InvoiceStatus.PAID,
          isPartiallyPaid: inv?.status === InvoiceStatus.PARTIALLY_PAID,
          invoiceStatus: (inv?.status || InvoiceStatus.PAID) as InvoiceStatus,
          alreadySettled: true,
        };
      }
    }
    throw err;
  }
}
