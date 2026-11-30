import { InvoiceStatus, PaymentEventSource, PaymentMethod, PaymentStatus, Prisma } from "@prisma/client";
import { AppError } from "../shared/error";

// In-Memory Database Store for Deterministic, Isolated Coordinator Testing
interface StoreData {
  invoices: Map<string, any>;
  payments: Map<string, any>;
  paymentEvents: any[];
  paymentWebhookEvents: Map<string, any>;
}

function createInMemoryStore(): StoreData {
  return {
    invoices: new Map(),
    payments: new Map(),
    paymentEvents: [],
    paymentWebhookEvents: new Map(),
  };
}

let store: StoreData;

const mockPrismaClient: any = {
  invoice: {
    findFirst: jest.fn(async (args: any) => {
      for (const inv of store.invoices.values()) {
        let match = true;
        if (args.where.id && inv.id !== args.where.id) match = false;
        if (args.where.organizationId && inv.organizationId !== args.where.organizationId) match = false;
        if (match) {
          const res = { ...inv };
          if (args.include?.payments) {
            const allPayments = Array.from(store.payments.values()).filter((p) => p.invoiceId === inv.id);
            res.payments = args.include.payments.where?.status
              ? allPayments.filter((p) => p.status === args.include.payments.where.status)
              : allPayments;
          }
          return res;
        }
      }
      return null;
    }),
    findUnique: jest.fn(async (args: any) => {
      const inv = store.invoices.get(args.where.id);
      return inv ? { ...inv } : null;
    }),
    update: jest.fn(async (args: any) => {
      const inv = store.invoices.get(args.where.id);
      if (!inv) throw new Error("Invoice not found in store");
      const updated = {
        ...inv,
        ...args.data,
        updatedAt: new Date(),
      };
      store.invoices.set(inv.id, updated);
      return { ...updated };
    }),
  },

  payment: {
    findFirst: jest.fn(async (args: any) => {
      for (const p of store.payments.values()) {
        let match = true;
        if (args.where.id && p.id !== args.where.id) match = false;
        if (args.where.razorpayOrderId && p.razorpayOrderId !== args.where.razorpayOrderId) match = false;
        if (args.where.razorpayPaymentId && p.razorpayPaymentId !== args.where.razorpayPaymentId) match = false;
        if (args.where.idempotencyKey && p.idempotencyKey !== args.where.idempotencyKey) match = false;
        if (match) {
          const res = { ...p };
          if (args.include?.invoice) {
            res.invoice = store.invoices.get(p.invoiceId) ? { ...store.invoices.get(p.invoiceId) } : undefined;
          }
          return res;
        }
      }
      return null;
    }),
    findUnique: jest.fn(async (args: any) => {
      const p = store.payments.get(args.where.id);
      if (!p) return null;
      const res = { ...p };
      if (args.include?.invoice) {
        res.invoice = store.invoices.get(p.invoiceId) ? { ...store.invoices.get(p.invoiceId) } : undefined;
      }
      return res;
    }),
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.payments.values());
      if (args.where) {
        if (args.where.invoiceId) results = results.filter((p) => p.invoiceId === args.where.invoiceId);
        if (args.where.status) results = results.filter((p) => p.status === args.where.status);
        if (args.where.id?.not) results = results.filter((p) => p.id !== args.where.id.not);
      }
      return results.map((p) => ({ ...p }));
    }),
    create: jest.fn(async (args: any) => {
      const id = args.data.id || `pmt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const payment = {
        id,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastCheckedAt: new Date(),
        paymentAttempts: 1,
      };
      store.payments.set(id, payment);
      return { ...payment };
    }),
    updateMany: jest.fn(async (args: any) => {
      let count = 0;
      for (const [id, p] of store.payments.entries()) {
        let match = true;
        if (args.where.id && p.id !== args.where.id) match = false;
        if (args.where.status && p.status !== args.where.status) match = false;
        if (match) {
          store.payments.set(id, {
            ...p,
            ...args.data,
            paymentAttempts: args.data.paymentAttempts?.increment
              ? p.paymentAttempts + args.data.paymentAttempts.increment
              : p.paymentAttempts,
          });
          count++;
        }
      }
      return { count };
    }),
    update: jest.fn(async (args: any) => {
      const p = store.payments.get(args.where.id);
      if (!p) throw new Error("Payment not found in store");
      const updated = {
        ...p,
        ...args.data,
        updatedAt: new Date(),
      };
      store.payments.set(p.id, updated);
      return { ...updated };
    }),
  },

  paymentEvent: {
    create: jest.fn(async (args: any) => {
      const event = {
        id: `evt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        ...args.data,
        createdAt: new Date(),
      };
      store.paymentEvents.push(event);
      return event;
    }),
    findMany: jest.fn(async (args: any) => {
      if (args.where?.paymentId) {
        if (typeof args.where.paymentId === "string") {
          return store.paymentEvents.filter((e) => e.paymentId === args.where.paymentId);
        }
        if (args.where.paymentId.in && Array.isArray(args.where.paymentId.in)) {
          return store.paymentEvents.filter((e) => args.where.paymentId.in.includes(e.paymentId));
        }
      }
      return [...store.paymentEvents];
    }),
  },

  paymentWebhookEvent: {
    create: jest.fn(async (args: any) => {
      const { razorpayEventId, eventType } = args.data;
      if (store.paymentWebhookEvents.has(razorpayEventId)) {
        const error: any = new Error("Unique constraint failed on the fields: (`razorpayEventId`)");
        error.code = "P2002";
        throw error;
      }
      const record = {
        id: `whe-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        razorpayEventId,
        eventType,
        receivedAt: new Date(),
        processedAt: null,
      };
      store.paymentWebhookEvents.set(razorpayEventId, record);
      return record;
    }),
    findUnique: jest.fn(async (args: any) => {
      return store.paymentWebhookEvents.get(args.where?.razorpayEventId) || null;
    }),
    update: jest.fn(async (args: any) => {
      const record = store.paymentWebhookEvents.get(args.where?.razorpayEventId);
      if (record) {
        Object.assign(record, args.data);
      }
      return record;
    }),
  },

  $transaction: jest.fn(async (fn: any) => {
    return fn(mockPrismaClient);
  }),
};

jest.mock("../lib/prisma", () => ({
  prisma: mockPrismaClient,
}));

import {
  validatePaymentAmount,
  settlePayment,
  processRefund,
  recordManualPayment,
} from "../services/finance/paymentCoordinator.service";

describe("Stage 4: Payment Settlement & Balance Management Coordinator", () => {
  const ORG_A = "org-alpha-100";
  const ORG_B = "org-beta-200";

  beforeEach(() => {
    jest.clearAllMocks();
    store = createInMemoryStore();
  });

  describe("1. validatePaymentAmount (Overpayment & Status Checks)", () => {
    it("accepts a valid payment amount equal to or less than balanceDue", async () => {
      store.invoices.set("inv-1", {
        id: "inv-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      const result = await validatePaymentAmount("inv-1", 400, ORG_A);
      expect(result.invoice.id).toBe("inv-1");
      expect(result.balanceDue).toBe(1000);
      expect(result.balanceDueDecimal?.toString()).toBe("1000");
    });

    it("rejects non-positive payment amounts", async () => {
      await expect(validatePaymentAmount("inv-1", 0, ORG_A)).rejects.toThrow(
        "Payment amount must be a positive number."
      );
      await expect(validatePaymentAmount("inv-1", -150, ORG_A)).rejects.toThrow(
        "Payment amount must be a positive number."
      );
      await expect(validatePaymentAmount("inv-1", NaN, ORG_A)).rejects.toThrow(
        "Payment amount must be a positive number."
      );
    });

    it("rejects payment for a non-existent invoice (404)", async () => {
      await expect(validatePaymentAmount("inv-nonexistent", 100, ORG_A)).rejects.toThrow(
        "Invoice not found."
      );
    });

    it("rejects payment for an invoice belonging to another organization (cross-tenant isolation)", async () => {
      store.invoices.set("inv-b", {
        id: "inv-b",
        organizationId: ORG_B,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      await expect(validatePaymentAmount("inv-b", 100, ORG_A)).rejects.toThrow("Invoice not found.");
    });

    it("rejects payment if invoice is already PAID in full", async () => {
      store.invoices.set("inv-paid", {
        id: "inv-paid",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("500.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });

      await expect(validatePaymentAmount("inv-paid", 100, ORG_A)).rejects.toThrow(
        "Invoice has already been paid in full."
      );
    });

    it("rejects payment when totalAmount is null (withheld unverified totals)", async () => {
      store.invoices.set("inv-unverified", {
        id: "inv-unverified",
        organizationId: ORG_A,
        totalAmount: null,
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: null,
        status: InvoiceStatus.SENT,
      });

      await expect(validatePaymentAmount("inv-unverified", 100, ORG_A)).rejects.toThrow(
        "Invoice total amount is unverified or missing."
      );
    });

    it("rejects overpayment when requested amount exceeds balanceDue", async () => {
      store.invoices.set("inv-partial", {
        id: "inv-partial",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("700.00"),
        balanceDue: new Prisma.Decimal("300.00"),
        status: InvoiceStatus.PARTIALLY_PAID,
      });

      // Existing settled payment of 700
      store.payments.set("pmt-prior", {
        id: "pmt-prior",
        invoiceId: "inv-partial",
        amount: 700,
        status: PaymentStatus.PAID,
      });

      // Outstanding balance is 300.00. Attempting 300.01 must be rejected.
      await expect(validatePaymentAmount("inv-partial", 300.01, ORG_A)).rejects.toThrow(
        /exceeds outstanding balance of ₹300.00. Overpayment is not permitted./
      );

      // Attempting exact remaining balance (300.00) must succeed
      const valid = await validatePaymentAmount("inv-partial", 300.0, ORG_A);
      expect(valid.balanceDue).toBe(300);
    });
  });

  describe("2. settlePayment (Atomic Settlement & Concurrency Protection)", () => {
    it("settles a full payment, transitions invoice status to PAID, and sets balanceDue to 0", async () => {
      store.invoices.set("inv-10", {
        id: "inv-10",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1500.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-10", {
        id: "pmt-10",
        invoiceId: "inv-10",
        amount: 1500.0,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_10",
        paymentAttempts: 1,
      });

      const result = await settlePayment({
        paymentId: "pmt-10",
        organizationId: ORG_A,
        razorpayPaymentId: "pay_10_full",
        signature: "sig_valid_10",
        source: PaymentEventSource.VERIFY,
        message: "Payment verified successfully",
      });

      expect(result.alreadySettled).toBe(false);
      expect(result.isFullyPaid).toBe(true);
      expect(result.isPartiallyPaid).toBe(false);
      expect(result.amountPaid).toBe(1500);
      expect(result.balanceDue).toBe(0);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PAID);

      // Check persisted state in store
      const storedPayment = store.payments.get("pmt-10");
      expect(storedPayment.status).toBe(PaymentStatus.PAID);
      expect(storedPayment.razorpayPaymentId).toBe("pay_10_full");

      const storedInvoice = store.invoices.get("inv-10");
      expect(storedInvoice.status).toBe(InvoiceStatus.PAID);
      expect(Number(storedInvoice.paidAmount)).toBe(1500);
      expect(Number(storedInvoice.balanceDue)).toBe(0);

      // Check audit event log
      expect(store.paymentEvents).toHaveLength(1);
      expect(store.paymentEvents[0]).toMatchObject({
        paymentId: "pmt-10",
        status: PaymentStatus.PAID,
        source: PaymentEventSource.VERIFY,
      });
    });

    it("settles a partial payment, transitions invoice to PARTIALLY_PAID, and computes exact balanceDue", async () => {
      store.invoices.set("inv-20", {
        id: "inv-20",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("2000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("2000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-20", {
        id: "pmt-20",
        invoiceId: "inv-20",
        amount: 600.0,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_20",
        paymentAttempts: 1,
      });

      const result = await settlePayment({
        paymentId: "pmt-20",
        organizationId: ORG_A,
        razorpayPaymentId: "pay_20_partial",
        source: PaymentEventSource.VERIFY,
      });

      expect(result.isFullyPaid).toBe(false);
      expect(result.isPartiallyPaid).toBe(true);
      expect(result.amountPaid).toBe(600);
      expect(result.balanceDue).toBe(1400);
      expect(result.invoiceStatus).toBe("PARTIALLY_PAID");

      const storedInvoice = store.invoices.get("inv-20");
      expect(storedInvoice.status).toBe("PARTIALLY_PAID");
      expect(Number(storedInvoice.paidAmount)).toBe(600);
      expect(Number(storedInvoice.balanceDue)).toBe(1400);
    });

    it("accumulates multiple partial payments until invoice reaches full payment", async () => {
      store.invoices.set("inv-multi", {
        id: "inv-multi",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-p1", {
        id: "pmt-p1",
        invoiceId: "inv-multi",
        amount: 350.0,
        currency: "INR",
        status: PaymentStatus.CREATED,
      });

      store.payments.set("pmt-p2", {
        id: "pmt-p2",
        invoiceId: "inv-multi",
        amount: 650.0,
        currency: "INR",
        status: PaymentStatus.CREATED,
      });

      // Settle Part 1
      const res1 = await settlePayment({
        paymentId: "pmt-p1",
        organizationId: ORG_A,
        source: PaymentEventSource.API,
      });
      expect(res1.isPartiallyPaid).toBe(true);
      expect(res1.amountPaid).toBe(350);
      expect(res1.balanceDue).toBe(650);
      expect(res1.invoiceStatus).toBe("PARTIALLY_PAID");

      // Settle Part 2
      const res2 = await settlePayment({
        paymentId: "pmt-p2",
        organizationId: ORG_A,
        source: PaymentEventSource.API,
      });
      expect(res2.isFullyPaid).toBe(true);
      expect(res2.isPartiallyPaid).toBe(false);
      expect(res2.amountPaid).toBe(1000);
      expect(res2.balanceDue).toBe(0);
      expect(res2.invoiceStatus).toBe(InvoiceStatus.PAID);
    });

    it("handles idempotent duplicate settlement gracefully without double-counting", async () => {
      store.invoices.set("inv-dup", {
        id: "inv-dup",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("500.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-dup", {
        id: "pmt-dup",
        invoiceId: "inv-dup",
        amount: 500,
        status: PaymentStatus.PAID,
        razorpayPaymentId: "pay_dup_123",
      });

      // Calling settlePayment on already settled payment with identical razorpayPaymentId
      const result = await settlePayment({
        paymentId: "pmt-dup",
        organizationId: ORG_A,
        razorpayPaymentId: "pay_dup_123",
        source: PaymentEventSource.WEBHOOK,
      });

      expect(result.alreadySettled).toBe(true);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PAID);
      expect(result.amountPaid).toBe(500);
      // No extra audit event created on idempotent return
      expect(store.paymentEvents).toHaveLength(0);
    });

    it("rejects already settled payment when a different payment ID is supplied (409 Conflict)", async () => {
      store.invoices.set("inv-conf", {
        id: "inv-conf",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("500.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-conf", {
        id: "pmt-conf",
        invoiceId: "inv-conf",
        amount: 500,
        status: PaymentStatus.PAID,
        razorpayPaymentId: "pay_initial_123",
      });

      await expect(
        settlePayment({
          paymentId: "pmt-conf",
          organizationId: ORG_A,
          razorpayPaymentId: "pay_different_456",
          source: PaymentEventSource.VERIFY,
        })
      ).rejects.toThrow("Payment was already verified with a different payment ID.");
    });

    it("enforces organization isolation: rejects cross-organization settlement with 403 Forbidden", async () => {
      store.invoices.set("inv-other-org", {
        id: "inv-other-org",
        organizationId: ORG_B,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      store.payments.set("pmt-other-org", {
        id: "pmt-other-org",
        invoiceId: "inv-other-org",
        amount: 500,
        status: PaymentStatus.CREATED,
      });

      // Caller from ORG_A attempts to settle payment for ORG_B
      await expect(
        settlePayment({
          paymentId: "pmt-other-org",
          organizationId: ORG_A,
          source: PaymentEventSource.VERIFY,
        })
      ).rejects.toThrow("Access denied: Payment belongs to a different organization.");
    });

    it("rejects settlement of payments not in a payable status", async () => {
      store.invoices.set("inv-failed", {
        id: "inv-failed",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      store.payments.set("pmt-failed", {
        id: "pmt-failed",
        invoiceId: "inv-failed",
        amount: 500,
        status: PaymentStatus.FAILED,
      });

      await expect(
        settlePayment({
          paymentId: "pmt-failed",
          organizationId: ORG_A,
          source: PaymentEventSource.API,
        })
      ).rejects.toThrow("Cannot settle payment with status FAILED.");
    });
  });

  describe("3. processRefund (Full & Partial Refunds, Balance Restoration)", () => {
    it("processes a full refund: marks payment REFUNDED, restores invoice balance, and reverts status", async () => {
      store.invoices.set("inv-ref", {
        id: "inv-ref",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-ref", {
        id: "pmt-ref",
        invoiceId: "inv-ref",
        amount: 1000.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      const refundResult = await processRefund({
        paymentId: "pmt-ref",
        organizationId: ORG_A,
        reason: "Customer order cancelled",
        source: PaymentEventSource.API,
      });

      expect(refundResult.refundedAmount).toBe(1000);
      expect(refundResult.amountPaid).toBe(0);
      expect(refundResult.balanceDue).toBe(1000);
      expect(refundResult.isFullyPaid).toBe(false);
      expect(refundResult.invoiceStatus).toBe(InvoiceStatus.SENT);

      const storedPayment = store.payments.get("pmt-ref");
      expect(storedPayment.status).toBe(PaymentStatus.REFUNDED);

      const storedInvoice = store.invoices.get("inv-ref");
      expect(storedInvoice.status).toBe(InvoiceStatus.SENT);
      expect(Number(storedInvoice.paidAmount)).toBe(0);
      expect(Number(storedInvoice.balanceDue)).toBe(1000);

      // Audit event
      expect(store.paymentEvents).toHaveLength(1);
      expect(store.paymentEvents[0]).toMatchObject({
        paymentId: "pmt-ref",
        status: PaymentStatus.REFUNDED,
        message: "Customer order cancelled",
      });
    });

    it("processes a partial refund: preserves original payment amount, restores balance, and sets status to PARTIALLY_PAID", async () => {
      store.invoices.set("inv-pref", {
        id: "inv-pref",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-pref", {
        id: "pmt-pref",
        invoiceId: "inv-pref",
        amount: 1000.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      // Partial refund of 300
      const refundResult = await processRefund({
        paymentId: "pmt-pref",
        organizationId: ORG_A,
        amount: 300,
        reason: "Partial goods return",
        source: PaymentEventSource.API,
      });

      expect(refundResult.refundedAmount).toBe(300);
      expect(refundResult.cumulativeRefundedAmount).toBe(300);
      expect(refundResult.remainingRefundableAmount).toBe(700);
      expect(refundResult.amountPaid).toBe(700);
      expect(refundResult.balanceDue).toBe(300);
      expect(refundResult.isPartiallyPaid).toBe(true);
      expect(refundResult.invoiceStatus).toBe("PARTIALLY_PAID");

      const storedPayment = store.payments.get("pmt-pref");
      // Payment remains PAID with original amount strictly preserved at 1000
      expect(storedPayment.status).toBe(PaymentStatus.PAID);
      expect(storedPayment.amount).toBe(1000);

      const storedInvoice = store.invoices.get("inv-pref");
      expect(storedInvoice.status).toBe("PARTIALLY_PAID");
      expect(Number(storedInvoice.paidAmount)).toBe(700);
      expect(Number(storedInvoice.balanceDue)).toBe(300);
    });

    it("rejects refund amounts exceeding the settled payment amount", async () => {
      store.invoices.set("inv-exceed", {
        id: "inv-exceed",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("500.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });

      store.payments.set("pmt-exceed", {
        id: "pmt-exceed",
        invoiceId: "inv-exceed",
        amount: 500,
        status: PaymentStatus.PAID,
      });

      await expect(
        processRefund({
          paymentId: "pmt-exceed",
          organizationId: ORG_A,
          amount: 500.01,
          source: PaymentEventSource.API,
        })
      ).rejects.toThrow(/cannot exceed the refundable payment amount of ₹500.00/);
    });

    it("rejects refunding an unsettled payment", async () => {
      store.invoices.set("inv-unsettled", {
        id: "inv-unsettled",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      store.payments.set("pmt-unsettled", {
        id: "pmt-unsettled",
        invoiceId: "inv-unsettled",
        amount: 500,
        status: PaymentStatus.CREATED,
      });

      await expect(
        processRefund({
          paymentId: "pmt-unsettled",
          organizationId: ORG_A,
          source: PaymentEventSource.API,
        })
      ).rejects.toThrow("Cannot refund payment with status CREATED. Only settled PAID payments can be refunded.");
    });

    // --- Hardened Refund Idempotency & Cumulative Balance Scenarios ---

    it("scenario 1: handles refund.created followed by refund.processed without double deduction", async () => {
      store.invoices.set("inv-idemp-1", {
        id: "inv-idemp-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });
      store.payments.set("pmt-idemp-1", {
        id: "pmt-idemp-1",
        invoiceId: "inv-idemp-1",
        amount: 1000.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      const canonicalRefundId = "rfnd_razorpay_001";

      // Step 1: refund.created arrives via webhook
      const res1 = await processRefund({
        paymentId: "pmt-idemp-1",
        organizationId: ORG_A,
        amount: 400,
        source: PaymentEventSource.WEBHOOK,
        refundId: canonicalRefundId,
        metadata: { razorpayRefundId: canonicalRefundId, webhookEvent: "refund.created" },
      });

      expect(res1.alreadyProcessed).toBe(false);
      expect(res1.refundedAmount).toBe(400);
      expect(res1.cumulativeRefundedAmount).toBe(400);
      expect(res1.remainingRefundableAmount).toBe(600);
      expect(res1.amountPaid).toBe(600);
      expect(res1.balanceDue).toBe(400);
      expect(res1.invoiceStatus).toBe("PARTIALLY_PAID");

      // Verify payment amount remains preserved at 1000
      expect(store.payments.get("pmt-idemp-1").amount).toBe(1000);
      expect(store.payments.get("pmt-idemp-1").status).toBe(PaymentStatus.PAID);
      expect(store.paymentEvents).toHaveLength(1);

      // Step 2: refund.processed arrives later with the same refundId
      const res2 = await processRefund({
        paymentId: "pmt-idemp-1",
        organizationId: ORG_A,
        amount: 400,
        source: PaymentEventSource.WEBHOOK,
        refundId: canonicalRefundId,
        metadata: { razorpayRefundId: canonicalRefundId, webhookEvent: "refund.processed" },
      });

      expect(res2.alreadyProcessed).toBe(true);
      expect(res2.refundedAmount).toBe(400);
      expect(res2.cumulativeRefundedAmount).toBe(400);
      expect(res2.remainingRefundableAmount).toBe(600);
      expect(res2.amountPaid).toBe(600);
      expect(res2.balanceDue).toBe(400);

      // Verify no double deduction occurred and no extra event was appended
      expect(store.payments.get("pmt-idemp-1").amount).toBe(1000);
      expect(Number(store.invoices.get("inv-idemp-1").paidAmount)).toBe(600);
      expect(Number(store.invoices.get("inv-idemp-1").balanceDue)).toBe(400);
      expect(store.paymentEvents).toHaveLength(1);
    });

    it("scenario 2: handles duplicate delivery of either refund event idempotently", async () => {
      store.invoices.set("inv-dup-1", {
        id: "inv-dup-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("800.00"),
        paidAmount: new Prisma.Decimal("800.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });
      store.payments.set("pmt-dup-1", {
        id: "pmt-dup-1",
        invoiceId: "inv-dup-1",
        amount: 800.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      const refundId = "rfnd_duplicate_delivery_002";

      // First delivery of refund.processed
      const firstCall = await processRefund({
        paymentId: "pmt-dup-1",
        organizationId: ORG_A,
        amount: 250,
        source: PaymentEventSource.WEBHOOK,
        refundId,
      });
      expect(firstCall.alreadyProcessed).toBe(false);
      expect(firstCall.amountPaid).toBe(550);
      expect(firstCall.balanceDue).toBe(250);

      // Exact duplicate delivery of refund.processed
      const secondCall = await processRefund({
        paymentId: "pmt-dup-1",
        organizationId: ORG_A,
        amount: 250,
        source: PaymentEventSource.WEBHOOK,
        refundId,
      });
      expect(secondCall.alreadyProcessed).toBe(true);
      expect(secondCall.amountPaid).toBe(550);
      expect(secondCall.balanceDue).toBe(250);

      // Third duplicate delivery
      const thirdCall = await processRefund({
        paymentId: "pmt-dup-1",
        organizationId: ORG_A,
        amount: 250,
        source: PaymentEventSource.WEBHOOK,
        refundId,
      });
      expect(thirdCall.alreadyProcessed).toBe(true);
      expect(thirdCall.amountPaid).toBe(550);
      expect(thirdCall.balanceDue).toBe(250);

      expect(store.paymentEvents).toHaveLength(1);
    });

    it("scenario 3: prevents double refund during concurrent delivery via lock mutual exclusion", async () => {
      store.invoices.set("inv-concurrent", {
        id: "inv-concurrent",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("600.00"),
        paidAmount: new Prisma.Decimal("600.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });
      store.payments.set("pmt-concurrent", {
        id: "pmt-concurrent",
        invoiceId: "inv-concurrent",
        amount: 600.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      const refundId = "rfnd_concurrent_lock_test";

      // Pre-acquire the concurrency lock to simulate thread A winning the race
      store.paymentWebhookEvents.set(`lock_refund_${refundId}`, {
        id: "whe-lock-1",
        razorpayEventId: `lock_refund_${refundId}`,
        eventType: "refund.lock",
      });

      // Thread B arrives concurrently and attempts to acquire the lock
      const concurrentResult = await processRefund({
        paymentId: "pmt-concurrent",
        organizationId: ORG_A,
        amount: 200,
        source: PaymentEventSource.WEBHOOK,
        refundId,
      });

      // Thread B detects P2002 conflict and yields alreadyProcessed: true without failing
      expect(concurrentResult.alreadyProcessed).toBe(true);
      expect(store.paymentEvents).toHaveLength(0);
    });

    it("scenario 4: correctly applies multiple legitimate partial refunds with cumulative tracking", async () => {
      store.invoices.set("inv-multi", {
        id: "inv-multi",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });
      store.payments.set("pmt-multi", {
        id: "pmt-multi",
        invoiceId: "inv-multi",
        amount: 1000.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      // Partial refund 1: ₹300
      const ref1 = await processRefund({
        paymentId: "pmt-multi",
        organizationId: ORG_A,
        amount: 300,
        refundId: "rfnd_legit_part_1",
        source: PaymentEventSource.API,
      });
      expect(ref1.refundedAmount).toBe(300);
      expect(ref1.cumulativeRefundedAmount).toBe(300);
      expect(ref1.remainingRefundableAmount).toBe(700);
      expect(ref1.amountPaid).toBe(700);
      expect(ref1.balanceDue).toBe(300);
      expect(ref1.invoiceStatus).toBe("PARTIALLY_PAID");
      expect(store.payments.get("pmt-multi").amount).toBe(1000); // Preserved!
      expect(store.payments.get("pmt-multi").status).toBe(PaymentStatus.PAID);

      // Partial refund 2: ₹400
      const ref2 = await processRefund({
        paymentId: "pmt-multi",
        organizationId: ORG_A,
        amount: 400,
        refundId: "rfnd_legit_part_2",
        source: PaymentEventSource.API,
      });
      expect(ref2.refundedAmount).toBe(400);
      expect(ref2.cumulativeRefundedAmount).toBe(700);
      expect(ref2.remainingRefundableAmount).toBe(300);
      expect(ref2.amountPaid).toBe(300);
      expect(ref2.balanceDue).toBe(700);
      expect(ref2.invoiceStatus).toBe("PARTIALLY_PAID");
      expect(store.payments.get("pmt-multi").amount).toBe(1000); // Preserved!
      expect(store.payments.get("pmt-multi").status).toBe(PaymentStatus.PAID);

      expect(store.paymentEvents).toHaveLength(2);
      expect(Number(store.paymentEvents[0].metadata.cumulativeRefundedAmount)).toBe(300);
      expect(Number(store.paymentEvents[1].metadata.cumulativeRefundedAmount)).toBe(700);
    });

    it("scenario 5: rejects cumulative partial refunds that exceed the original payment amount", async () => {
      store.invoices.set("inv-exceed-cumul", {
        id: "inv-exceed-cumul",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });
      store.payments.set("pmt-exceed-cumul", {
        id: "pmt-exceed-cumul",
        invoiceId: "inv-exceed-cumul",
        amount: 1000.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      // Refund ₹700 first
      await processRefund({
        paymentId: "pmt-exceed-cumul",
        organizationId: ORG_A,
        amount: 700,
        refundId: "rfnd_part_700",
        source: PaymentEventSource.API,
      });

      // Try to refund ₹350 (only ₹300 remaining)
      await expect(
        processRefund({
          paymentId: "pmt-exceed-cumul",
          organizationId: ORG_A,
          amount: 350,
          refundId: "rfnd_part_350_invalid",
          source: PaymentEventSource.API,
        })
      ).rejects.toThrow(
        /Refund amount \(₹350\.00\) cannot exceed the refundable payment amount of ₹300\.00 \(original payment: ₹1000\.00, previously refunded: ₹700\.00\)/
      );

      // Balances remain at 300 paid / 700 due
      expect(Number(store.invoices.get("inv-exceed-cumul").paidAmount)).toBe(300);
      expect(Number(store.invoices.get("inv-exceed-cumul").balanceDue)).toBe(700);
    });

    it("scenario 6: processes full refund after partial refunds and transitions payment to REFUNDED", async () => {
      store.invoices.set("inv-finish", {
        id: "inv-finish",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-31"),
      });
      store.payments.set("pmt-finish", {
        id: "pmt-finish",
        invoiceId: "inv-finish",
        amount: 1000.0,
        currency: "INR",
        status: PaymentStatus.PAID,
      });

      // Partial refund 1: ₹400
      await processRefund({
        paymentId: "pmt-finish",
        organizationId: ORG_A,
        amount: 400,
        refundId: "rfnd_step_1",
        source: PaymentEventSource.API,
      });

      // Final refund: exactly remaining ₹600
      const finalResult = await processRefund({
        paymentId: "pmt-finish",
        organizationId: ORG_A,
        amount: 600,
        refundId: "rfnd_step_2",
        source: PaymentEventSource.API,
      });

      expect(finalResult.refundedAmount).toBe(600);
      expect(finalResult.cumulativeRefundedAmount).toBe(1000);
      expect(finalResult.remainingRefundableAmount).toBe(0);
      expect(finalResult.amountPaid).toBe(0);
      expect(finalResult.balanceDue).toBe(1000);
      expect(finalResult.isFullyPaid).toBe(false);
      expect(finalResult.isPartiallyPaid).toBe(false);
      expect(finalResult.invoiceStatus).toBe(InvoiceStatus.SENT);

      // Payment transitions to REFUNDED, while original amount is preserved at 1000
      const storedPayment = store.payments.get("pmt-finish");
      expect(storedPayment.status).toBe(PaymentStatus.REFUNDED);
      expect(storedPayment.amount).toBe(1000);

      // Cannot refund any further once fully refunded
      await expect(
        processRefund({
          paymentId: "pmt-finish",
          organizationId: ORG_A,
          amount: 50,
          refundId: "rfnd_after_full",
          source: PaymentEventSource.API,
        })
      ).rejects.toThrow("Cannot refund payment with status REFUNDED. Only settled PAID payments can be refunded.");
    });
  });

  describe("4. recordManualPayment (Offline Payment Recording)", () => {
    it("records a manual cash payment and updates invoice status atomically", async () => {
      store.invoices.set("inv-manual", {
        id: "inv-manual",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1200.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1200.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      const settlement = await recordManualPayment({
        invoiceId: "inv-manual",
        organizationId: ORG_A,
        amount: 1200.0,
        method: "CASH",
        reference: "CASH-RECEIPT-9988",
        notes: "Paid in cash at branch office",
        userId: "user-admin-1",
      });

      expect(settlement.isFullyPaid).toBe(true);
      expect(settlement.amountPaid).toBe(1200);
      expect(settlement.balanceDue).toBe(0);
      expect(settlement.invoiceStatus).toBe(InvoiceStatus.PAID);

      const storedInvoice = store.invoices.get("inv-manual");
      expect(storedInvoice.status).toBe(InvoiceStatus.PAID);
      expect(Number(storedInvoice.paidAmount)).toBe(1200);
      expect(Number(storedInvoice.balanceDue)).toBe(0);

      expect(store.paymentEvents).toHaveLength(1);
      expect(store.paymentEvents[0].metadata).toMatchObject({
        offlineMethod: "CASH",
        reference: "CASH-RECEIPT-9988",
        recordedByUserId: "user-admin-1",
      });
    });

    it("rejects manual payment if it exceeds invoice balanceDue", async () => {
      store.invoices.set("inv-m-over", {
        id: "inv-m-over",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      await expect(
        recordManualPayment({
          invoiceId: "inv-m-over",
          organizationId: ORG_A,
          amount: 600,
          method: "CHEQUE",
          reference: "CHQ-1234",
        })
      ).rejects.toThrow(/exceeds outstanding balance of ₹500.00/);
    });
  });

  describe("5. High Precision & Zero Floating-Point Drift", () => {
    it("settles 3-way fractional split payments (33.33 + 33.33 + 33.34 = 100.00) with zero drift", async () => {
      store.invoices.set("inv-fractional", {
        id: "inv-fractional",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("100.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("100.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      // Payment 1: 33.33
      store.payments.set("pmt-f1", {
        id: "pmt-f1",
        invoiceId: "inv-fractional",
        amount: 33.33,
        status: PaymentStatus.CREATED,
      });
      const s1 = await settlePayment({ paymentId: "pmt-f1", organizationId: ORG_A, source: PaymentEventSource.API });
      expect(s1.amountPaid).toBe(33.33);
      expect(s1.balanceDue).toBe(66.67);
      expect(s1.invoiceStatus).toBe("PARTIALLY_PAID");

      // Payment 2: 33.33
      store.payments.set("pmt-f2", {
        id: "pmt-f2",
        invoiceId: "inv-fractional",
        amount: 33.33,
        status: PaymentStatus.CREATED,
      });
      const s2 = await settlePayment({ paymentId: "pmt-f2", organizationId: ORG_A, source: PaymentEventSource.API });
      expect(s2.amountPaid).toBe(66.66);
      expect(s2.balanceDue).toBe(33.34);
      expect(s2.invoiceStatus).toBe("PARTIALLY_PAID");

      // Payment 3: 33.34
      store.payments.set("pmt-f3", {
        id: "pmt-f3",
        invoiceId: "inv-fractional",
        amount: 33.34,
        status: PaymentStatus.CREATED,
      });
      const s3 = await settlePayment({ paymentId: "pmt-f3", organizationId: ORG_A, source: PaymentEventSource.API });
      expect(s3.amountPaid).toBe(100.0);
      expect(s3.balanceDue).toBe(0.0);
      expect(s3.isFullyPaid).toBe(true);
      expect(s3.invoiceStatus).toBe(InvoiceStatus.PAID);
    });
  });
});
