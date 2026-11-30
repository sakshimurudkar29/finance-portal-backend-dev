import {
  Invoice,
  InvoiceStatus,
  Payment,
  PaymentEventSource,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ReconciliationStatus,
} from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { razorpay } from "../../lib/razorpay";
import { recordPaymentEvent } from "./paymentAudit.service";
import { settlePayment } from "../finance/paymentCoordinator.service";
import { toMoney, isLessThan } from "../../shared/utils/money";
import {
  calculateOutstandingBalance,
  deriveInvoiceStatus,
} from "../finance/invoiceService";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";

export type ReconciliationResult = {
  paymentId: string;
  invoiceId: string;
  status: PaymentStatus;
  razorpayPaymentId: string | null;
  reconciled: boolean;
  amountPaid?: number;
  balanceDue?: number | null;
  invoiceStatus?: InvoiceStatus | string;
  requiresReview?: boolean;
  warning?: string;
};

export function paymentMethod(method: string | undefined): PaymentMethod {
  return method === "card" ? PaymentMethod.CARD : PaymentMethod.RAZORPAY;
}

/**
 * Synchronizes and recalculates the true financial balances (paidAmount, balanceDue)
 * and status of an invoice across all its eligible settled Payment records and refunds.
 * Never fabricates payments and never marks an invoice PAID without valid settled funds.
 */
export async function syncInvoiceBalance(
  invoiceId: string,
  organizationId?: string,
  txClient?: Prisma.TransactionClient
): Promise<{
  invoice: Invoice;
  amountPaid: number;
  amountPaidDecimal: Prisma.Decimal;
  balanceDue: number | null;
  balanceDueDecimal: Prisma.Decimal | null;
  status: InvoiceStatus;
  isFullyPaid: boolean;
  isPartiallyPaid: boolean;
}> {
  const client = txClient || prisma;

  const invoice = await client.invoice.findFirst({
    where: {
      id: invoiceId,
      ...(organizationId ? { organizationId } : {}),
    },
    include: {
      payments: true,
    },
  });

  if (!invoice) {
    throw AppError.notFound("Invoice not found.");
  }

  // 1. Fetch all PaymentEvent records to account for partial or full refunds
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

  // 2. Only genuinely settled PAID payments contribute to paidAmount (minus any refunds)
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

  // 3. Derive authoritative lifecycle status
  const newStatus = deriveInvoiceStatus({
    totalAmount: invoice.totalAmount,
    amountPaid: balanceInfo.amountPaidDecimal,
    dueDate: invoice.dueDate,
    currentStatus: invoice.status,
    supportsPartialPaidEnum: true,
  });

  // 4. Update the invoice record
  const updatedInvoice = await client.invoice.update({
    where: { id: invoice.id },
    data: {
      paidAmount: balanceInfo.amountPaidDecimal,
      balanceDue: balanceInfo.balanceDueDecimal,
      status: newStatus as InvoiceStatus,
    },
  });

  return {
    invoice: updatedInvoice,
    amountPaid: balanceInfo.amountPaid,
    amountPaidDecimal: balanceInfo.amountPaidDecimal,
    balanceDue: balanceInfo.balanceDue,
    balanceDueDecimal: balanceInfo.balanceDueDecimal,
    status: newStatus as InvoiceStatus,
    isFullyPaid: balanceInfo.isFullyPaid,
    isPartiallyPaid: balanceInfo.isPartiallyPaid,
  };
}

/**
 * Reconciles an invoice's payments against Razorpay order state and synchronizes
 * invoice balanceDue, paidAmount, and status through the Stage 4 Payment Coordinator.
 * Enforces organization-level tenant isolation and prevents double-settlement.
 */
export async function reconcilePayment(
  invoiceId: string,
  organizationId?: string,
  txClient?: Prisma.TransactionClient,
  options?: { confirmGhostReset?: boolean }
): Promise<ReconciliationResult> {
  const client = txClient || prisma;

  // 1. Fetch invoice with tenant isolation
  const invoice = await client.invoice.findFirst({
    where: {
      id: invoiceId,
      ...(organizationId ? { organizationId } : {}),
    },
    include: {
      payments: {
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!invoice) {
    throw AppError.notFound("Invoice not found.");
  }

  // 2. Handle invoices with NO payment records
  if (!invoice.payments || invoice.payments.length === 0) {
    const hasReportedSettlement =
      invoice.status === InvoiceStatus.PAID ||
      invoice.status === ("PARTIALLY_PAID" as InvoiceStatus) ||
      (invoice.paidAmount !== null && Number(invoice.paidAmount) > 0);

    if (hasReportedSettlement) {
      const isHistoricalOrOffline =
        invoice.isLegacyRecord ||
        (invoice.reconciliationNotes &&
          /historical|legacy|offline|cheque|cash|wire|manual/i.test(invoice.reconciliationNotes));

      // If uncertain and not explicitly confirmed to reset ghost status:
      if (isHistoricalOrOffline || !options?.confirmGhostReset) {
        // PRESERVE historical financial values and FLAG for review!
        // Do NOT silently erase paidAmount or revert status.
        await client.invoice.update({
          where: { id: invoice.id },
          data: {
            reconciliationStatus: ReconciliationStatus.DISCREPANCY,
            reconciliationNotes: invoice.reconciliationNotes
              ? `${invoice.reconciliationNotes} | [AUDIT] Settlement preserved without payment records; flagged for review.`
              : "[AUDIT] Settlement preserved without payment records; flagged for review.",
          },
        });

        return {
          paymentId: "none",
          invoiceId: invoice.id,
          status: PaymentStatus.PENDING,
          razorpayPaymentId: null,
          reconciled: false,
          requiresReview: true,
          amountPaid: Number(invoice.paidAmount ?? 0),
          balanceDue: invoice.balanceDue !== null ? Number(invoice.balanceDue) : null,
          invoiceStatus: invoice.status,
          warning: "Historical or unverified settlement preserved without payment records; flagged for review.",
        };
      }

      // If explicitly confirmed as a ghost invoice (options?.confirmGhostReset === true):
      const sync = await syncInvoiceBalance(invoice.id, organizationId, client);
      await client.invoice.update({
        where: { id: invoice.id },
        data: {
          reconciliationStatus: ReconciliationStatus.DISCREPANCY,
          reconciliationNotes: "[AUDIT] Confirmed ghost settlement corrected; balances recalculated to 0.",
        },
      });

      return {
        paymentId: "none",
        invoiceId: invoice.id,
        status: PaymentStatus.FAILED,
        razorpayPaymentId: null,
        reconciled: true,
        amountPaid: sync.amountPaid,
        balanceDue: sync.balanceDue,
        invoiceStatus: sync.status,
      };
    }

    throw new Error("No payment exists for this invoice.");
  }

  // 3. Inspect candidate payment
  const payment = invoice.payments[0];

  // If the candidate payment is already settled as PAID, re-sync invoice balances idempotently
  if (payment.status === PaymentStatus.PAID) {
    const sync = await syncInvoiceBalance(invoice.id, organizationId, client);
    return {
      paymentId: payment.id,
      invoiceId: invoice.id,
      status: PaymentStatus.PAID,
      razorpayPaymentId: payment.razorpayPaymentId,
      reconciled: true,
      amountPaid: sync.amountPaid,
      balanceDue: sync.balanceDue,
      invoiceStatus: sync.status,
    };
  }

  // If the candidate payment is REFUNDED, re-sync invoice balances
  if (payment.status === PaymentStatus.REFUNDED) {
    const sync = await syncInvoiceBalance(invoice.id, organizationId, client);
    return {
      paymentId: payment.id,
      invoiceId: invoice.id,
      status: PaymentStatus.REFUNDED,
      razorpayPaymentId: payment.razorpayPaymentId,
      reconciled: true,
      amountPaid: sync.amountPaid,
      balanceDue: sync.balanceDue,
      invoiceStatus: sync.status,
    };
  }

  // 4. Fetch status from Razorpay for unsettled payments (CREATED, PENDING, EXPIRED)
  let razorpayPayments: any = { items: [] };
  try {
    razorpayPayments = await razorpay.orders.fetchPayments(payment.razorpayOrderId);
  } catch (err: any) {
    logger.warn(
      { err: err?.message, razorpayOrderId: payment.razorpayOrderId },
      "Failed to fetch Razorpay order payments during reconciliation; retaining current state."
    );
    razorpayPayments = { items: [] };
  }

  const capturedPayment = razorpayPayments.items?.find(
    (item: any) => item.status === "captured"
  );
  const failedPayment = razorpayPayments.items?.find(
    (item: any) => item.status === "failed"
  );

  // 5. If captured: settle payment atomically via Payment Coordinator
  if (capturedPayment) {
    const settlement = await settlePayment(
      {
        paymentId: payment.id,
        organizationId: invoice.organizationId,
        source: PaymentEventSource.RECONCILIATION,
        razorpayPaymentId: capturedPayment.id,
        method: paymentMethod(capturedPayment.method),
        paidAt: payment.paidAt ?? new Date(),
        message: "Payment reconciled from Razorpay",
        metadata: {
          razorpayPaymentId: capturedPayment.id,
          reconciledVia: "reconcilePayment",
        },
      },
      client
    );

    const sync = await syncInvoiceBalance(invoice.id, organizationId, client);

    return {
      paymentId: settlement.payment.id,
      invoiceId: invoice.id,
      status: settlement.payment.status,
      razorpayPaymentId: settlement.payment.razorpayPaymentId,
      reconciled: true,
      amountPaid: sync.amountPaid,
      balanceDue: sync.balanceDue,
      invoiceStatus: sync.status,
    };
  }

  // 6. If failed: update payment status to FAILED and record audit event
  if (failedPayment) {
    const updatedPayment = await client.payment.update({
      where: { id: payment.id },
      data: {
        razorpayPaymentId: failedPayment.id,
        status: PaymentStatus.FAILED,
        failureReason: failedPayment.error_description || "Payment failed at Razorpay",
        lastCheckedAt: new Date(),
      },
    });

    await recordPaymentEvent({
      paymentId: updatedPayment.id,
      previousStatus: payment.status,
      status: PaymentStatus.FAILED,
      source: PaymentEventSource.RECONCILIATION,
      message: "Payment failure reconciled from Razorpay",
      metadata: { razorpayPaymentId: failedPayment.id },
    });

    const sync = await syncInvoiceBalance(invoice.id, organizationId, client);

    return {
      paymentId: updatedPayment.id,
      invoiceId: invoice.id,
      status: updatedPayment.status,
      razorpayPaymentId: updatedPayment.razorpayPaymentId,
      reconciled: true,
      amountPaid: sync.amountPaid,
      balanceDue: sync.balanceDue,
      invoiceStatus: sync.status,
    };
  }

  // 7. Still pending/unsettled: update check timestamp without modifying balance
  const updatedPayment = await client.payment.update({
    where: { id: payment.id },
    data: { lastCheckedAt: new Date() },
  });

  const currentSync = await syncInvoiceBalance(invoice.id, organizationId, client);

  return {
    paymentId: updatedPayment.id,
    invoiceId: invoice.id,
    status: updatedPayment.status,
    razorpayPaymentId: updatedPayment.razorpayPaymentId,
    reconciled: false,
    amountPaid: currentSync.amountPaid,
    balanceDue: currentSync.balanceDue,
    invoiceStatus: currentSync.status,
  };
}

/**
 * Reconciles outstanding unsettled payments across invoices with strict tenant isolation.
 * If organizationId is specified, restricts reconciliation exclusively to that tenant.
 */
export async function reconcileOutstandingPayments(organizationId?: string): Promise<number> {
  const whereClause: any = {
    status: {
      in: [PaymentStatus.CREATED, PaymentStatus.PENDING, PaymentStatus.EXPIRED],
    },
  };

  if (organizationId) {
    whereClause.invoice = {
      organizationId,
    };
  }

  const payments = await prisma.payment.findMany({
    where: whereClause,
    select: {
      invoiceId: true,
      invoice: {
        select: { organizationId: true },
      },
    },
    distinct: ["invoiceId"],
    take: 100,
  });

  const results = await Promise.allSettled(
    payments.map((p) =>
      reconcilePayment(p.invoiceId, organizationId || p.invoice?.organizationId)
    )
  );

  return results.filter((result) => result.status === "fulfilled").length;
}
