import { InvoiceStatus, PaymentEventSource, PaymentMethod, PaymentStatus, Prisma, ReconciliationStatus } from "@prisma/client";
import { AppError } from "../shared/error";

// In-Memory Database Store for Deterministic, Isolated Payment Reconciliation Testing
interface StoreData {
  invoices: Map<string, any>;
  payments: Map<string, any>;
  paymentEvents: any[];
}

function createInMemoryStore(): StoreData {
  return {
    invoices: new Map(),
    payments: new Map(),
    paymentEvents: [],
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
            const allPayments = Array.from(store.payments.values())
              .filter((p) => p.invoiceId === inv.id)
              .sort((a, b) => (b.createdAt?.getTime?.() || 0) - (a.createdAt?.getTime?.() || 0));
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
        if (args.where.invoiceId && p.invoiceId !== args.where.invoiceId) match = false;
        if (args.where.razorpayOrderId && p.razorpayOrderId !== args.where.razorpayOrderId) match = false;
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
    findUniqueOrThrow: jest.fn(async (args: any) => {
      const p = store.payments.get(args.where.id);
      if (!p) throw new Error("Payment not found");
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
        if (args.where.status) {
          if (typeof args.where.status === "string") {
            results = results.filter((p) => p.status === args.where.status);
          } else if (args.where.status.in && Array.isArray(args.where.status.in)) {
            results = results.filter((p) => args.where.status.in.includes(p.status));
          }
        }
        if (args.where.invoice?.organizationId) {
          results = results.filter((p) => {
            const inv = store.invoices.get(p.invoiceId);
            return inv && inv.organizationId === args.where.invoice.organizationId;
          });
        }
      }
      return results.map((p) => {
        const res = { ...p };
        const inv = store.invoices.get(p.invoiceId);
        if (inv) res.invoice = { organizationId: inv.organizationId };
        return res;
      });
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
    updateMany: jest.fn(async (args: any) => {
      let count = 0;
      for (const [id, p] of store.payments.entries()) {
        let match = true;
        if (args.where.id && p.id !== args.where.id) match = false;
        if (args.where.status && p.status !== args.where.status) match = false;
        if (match) {
          const updated = { ...p, ...args.data, updatedAt: new Date() };
          store.payments.set(id, updated);
          count++;
        }
      }
      return { count };
    }),
  },

  paymentEvent: {
    create: jest.fn(async (args: any) => {
      const id = `pe-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const record = {
        id,
        ...args.data,
        createdAt: new Date(),
      };
      store.paymentEvents.push(record);
      return { ...record };
    }),
    findMany: jest.fn(async (args: any) => {
      let results = [...store.paymentEvents];
      if (args.where?.paymentId) {
        if (typeof args.where.paymentId === "string") {
          results = results.filter((e) => e.paymentId === args.where.paymentId);
        } else if (args.where.paymentId.in) {
          results = results.filter((e) => args.where.paymentId.in.includes(e.paymentId));
        }
      }
      return results.map((e) => ({ ...e }));
    }),
  },

  $transaction: jest.fn(async (fn: any) => {
    if (typeof fn === "function") {
      return fn(mockPrismaClient);
    }
    if (Array.isArray(fn)) {
      return Promise.all(fn);
    }
    return fn;
  }),
};

// Mock prisma and razorpay
jest.mock("../lib/prisma", () => ({ prisma: mockPrismaClient }));

const mockRazorpay = {
  orders: {
    fetchPayments: jest.fn(),
  },
};
jest.mock("../lib/razorpay", () => ({ razorpay: mockRazorpay }));

import {
  reconcilePayment,
  reconcileOutstandingPayments,
  syncInvoiceBalance,
} from "../services/payment/paymentReconciliation.service";

describe("Stage 6 Phase 6A: Payment Reconciliation Security & Financial Integrity", () => {
  const ORG_A = "org-alpha-100";
  const ORG_B = "org-bravo-200";

  beforeEach(() => {
    store = createInMemoryStore();
    jest.clearAllMocks();
  });

  describe("1. Full payment reconciliation", () => {
    it("reconciles a captured full payment, sets paidAmount = totalAmount, balanceDue = 0, and status = PAID", async () => {
      const invoice = {
        id: "inv-full-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-full-1",
        invoiceId: invoice.id,
        amount: 1000,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_full_100",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [
          {
            id: "pay_rzp_full_1",
            status: "captured",
            method: "card",
            amount: 100000,
          },
        ],
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(true);
      expect(result.status).toBe(PaymentStatus.PAID);
      expect(result.amountPaid).toBe(1000);
      expect(result.balanceDue).toBe(0);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PAID);

      // Verify invoice in store
      const updatedInvoice = store.invoices.get(invoice.id);
      expect(Number(updatedInvoice.paidAmount)).toBe(1000);
      expect(Number(updatedInvoice.balanceDue)).toBe(0);
      expect(updatedInvoice.status).toBe(InvoiceStatus.PAID);

      // Verify PaymentEvent created
      const event = store.paymentEvents.find((e) => e.paymentId === payment.id);
      expect(event).toBeDefined();
      expect(event.source).toBe(PaymentEventSource.RECONCILIATION);
      expect(event.status).toBe(PaymentStatus.PAID);
    });
  });

  describe("2. Partial payment reconciliation", () => {
    it("reconciles a captured partial payment, sets paidAmount = 400, balanceDue = 600, and status = PARTIALLY_PAID", async () => {
      const invoice = {
        id: "inv-partial-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-partial-1",
        invoiceId: invoice.id,
        amount: 400,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_partial_400",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [
          {
            id: "pay_rzp_partial_400",
            status: "captured",
            method: "upi",
            amount: 40000,
          },
        ],
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(true);
      expect(result.status).toBe(PaymentStatus.PAID);
      expect(result.amountPaid).toBe(400);
      expect(result.balanceDue).toBe(600);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PARTIALLY_PAID);

      const updatedInvoice = store.invoices.get(invoice.id);
      expect(Number(updatedInvoice.paidAmount)).toBe(400);
      expect(Number(updatedInvoice.balanceDue)).toBe(600);
      expect(updatedInvoice.status).toBe(InvoiceStatus.PARTIALLY_PAID);
    });
  });

  describe("3. Multiple payments against one invoice", () => {
    it("aggregates multiple settled payments (400 settled + 600 reconciled) and transitions status to PAID", async () => {
      const invoice = {
        id: "inv-multi-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("400.00"),
        balanceDue: new Prisma.Decimal("600.00"),
        status: InvoiceStatus.PARTIALLY_PAID,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      // Prior settled payment 1
      const pay1 = {
        id: "pay-multi-1",
        invoiceId: invoice.id,
        amount: 400,
        currency: "INR",
        status: PaymentStatus.PAID,
        razorpayPaymentId: "pay_prior_400",
        createdAt: new Date(Date.now() - 3600000),
      };
      store.payments.set(pay1.id, pay1);

      // Unsettled payment 2
      const pay2 = {
        id: "pay-multi-2",
        invoiceId: invoice.id,
        amount: 600,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_multi_600",
        createdAt: new Date(),
      };
      store.payments.set(pay2.id, pay2);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [
          {
            id: "pay_rzp_multi_600",
            status: "captured",
            method: "netbanking",
            amount: 60000,
          },
        ],
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(true);
      expect(result.amountPaid).toBe(1000);
      expect(result.balanceDue).toBe(0);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PAID);

      const updatedInvoice = store.invoices.get(invoice.id);
      expect(Number(updatedInvoice.paidAmount)).toBe(1000);
      expect(Number(updatedInvoice.balanceDue)).toBe(0);
      expect(updatedInvoice.status).toBe(InvoiceStatus.PAID);
    });
  });

  describe("4. Refunded payments", () => {
    it("respects cumulative refunds: accounts only for net settled funds", async () => {
      const invoice = {
        id: "inv-refund-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("1000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-refund-1",
        invoiceId: invoice.id,
        amount: 1000,
        currency: "INR",
        status: PaymentStatus.PAID,
        razorpayPaymentId: "pay_rzp_ref_1",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      // Record partial refund event of ₹300
      store.paymentEvents.push({
        id: "evt-ref-1",
        paymentId: payment.id,
        status: PaymentStatus.PAID,
        source: PaymentEventSource.API,
        metadata: { refundId: "rfnd_abc_1", refundAmount: 300 },
        createdAt: new Date(),
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(true);
      expect(result.amountPaid).toBe(700); // 1000 - 300
      expect(result.balanceDue).toBe(300);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PARTIALLY_PAID);
    });

    it("fully refunded payment counts as ₹0 settled funds", async () => {
      const invoice = {
        id: "inv-fullref-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-fullref-1",
        invoiceId: invoice.id,
        amount: 500,
        currency: "INR",
        status: PaymentStatus.REFUNDED,
        razorpayPaymentId: "pay_fullref_1",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(true);
      expect(result.amountPaid).toBe(0);
      expect(result.balanceDue).toBe(500);
      expect(result.invoiceStatus).toBe(InvoiceStatus.SENT);
    });
  });

  describe("5. Failed and pending payments", () => {
    it("handles failed Razorpay payment: sets payment status FAILED and does not credit paidAmount", async () => {
      const invoice = {
        id: "inv-fail-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("800.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("800.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-20"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-fail-1",
        invoiceId: invoice.id,
        amount: 800,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_fail_800",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [
          {
            id: "pay_rzp_fail_1",
            status: "failed",
            error_description: "Card declined by issuing bank",
          },
        ],
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(true);
      expect(result.status).toBe(PaymentStatus.FAILED);
      expect(result.amountPaid).toBe(0);
      expect(result.balanceDue).toBe(800);
      expect(result.invoiceStatus).toBe(InvoiceStatus.SENT);

      const updatedPayment = store.payments.get(payment.id);
      expect(updatedPayment.status).toBe(PaymentStatus.FAILED);
      expect(updatedPayment.failureReason).toContain("Card declined");
    });

    it("handles pending/unsettled Razorpay payment without altering balances", async () => {
      const invoice = {
        id: "inv-pending-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("600.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("600.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-20"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-pending-1",
        invoiceId: invoice.id,
        amount: 600,
        currency: "INR",
        status: PaymentStatus.PENDING,
        razorpayOrderId: "order_pending_600",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [], // No captured or failed payments yet
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(false);
      expect(result.status).toBe(PaymentStatus.PENDING);
      expect(result.amountPaid).toBe(0);
      expect(result.balanceDue).toBe(600);
      expect(result.invoiceStatus).toBe(InvoiceStatus.SENT);
    });
  });

  describe("6. Cross-tenant reconciliation attempts", () => {
    it("enforces tenant boundary: Org A cannot reconcile Org B's invoice (returns 404 / AppError.notFound)", async () => {
      const invoiceB = {
        id: "inv-orgB-1",
        organizationId: ORG_B,
        totalAmount: new Prisma.Decimal("5000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("5000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-25"),
        createdAt: new Date(),
      };
      store.invoices.set(invoiceB.id, invoiceB);

      const payB = {
        id: "pay-orgB-1",
        invoiceId: invoiceB.id,
        amount: 5000,
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_orgB_5000",
        createdAt: new Date(),
      };
      store.payments.set(payB.id, payB);

      // Org A attempts to reconcile Org B's invoice
      await expect(reconcilePayment(invoiceB.id, ORG_A)).rejects.toThrow("Invoice not found.");

      // Verify Org B's invoice is completely untouched
      const untouched = store.invoices.get(invoiceB.id);
      expect(untouched.status).toBe(InvoiceStatus.SENT);
      expect(Number(untouched.paidAmount)).toBe(0);
    });

    it("reconcileOutstandingPayments with organizationId only processes that organization's invoices", async () => {
      // Org A invoice & payment
      const invA = {
        id: "inv-out-A",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("100.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("100.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invA.id, invA);
      store.payments.set("pay-out-A", {
        id: "pay-out-A",
        invoiceId: invA.id,
        amount: 100,
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_out_A",
        createdAt: new Date(),
      });

      // Org B invoice & payment
      const invB = {
        id: "inv-out-B",
        organizationId: ORG_B,
        totalAmount: new Prisma.Decimal("200.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("200.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invB.id, invB);
      store.payments.set("pay-out-B", {
        id: "pay-out-B",
        invoiceId: invB.id,
        amount: 200,
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_out_B",
        createdAt: new Date(),
      });

      mockRazorpay.orders.fetchPayments.mockResolvedValue({ items: [] });

      const processedCount = await reconcileOutstandingPayments(ORG_A);
      expect(processedCount).toBe(1); // Only Org A processed
    });
  });

  describe("7. Duplicate reconciliation runs", () => {
    it("is strictly idempotent: running reconciliation twice on the same payment does not double-credit paidAmount", async () => {
      const invoice = {
        id: "inv-idem-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1500.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-idem-1",
        invoiceId: invoice.id,
        amount: 1500,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_idem_1500",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [{ id: "pay_rzp_idem_1", status: "captured", method: "card", amount: 150000 }],
      });

      // Run 1
      const res1 = await reconcilePayment(invoice.id, ORG_A);
      expect(res1.amountPaid).toBe(1500);
      expect(res1.balanceDue).toBe(0);

      // Run 2 (duplicate delivery)
      const res2 = await reconcilePayment(invoice.id, ORG_A);
      expect(res2.amountPaid).toBe(1500); // Strictly not 3000!
      expect(res2.balanceDue).toBe(0);
      expect(res2.status).toBe(PaymentStatus.PAID);

      const inv = store.invoices.get(invoice.id);
      expect(Number(inv.paidAmount)).toBe(1500);
      expect(Number(inv.balanceDue)).toBe(0);
    });
  });

  describe("8. Concurrent reconciliation", () => {
    it("handles concurrent reconciliation runs safely via optimistic locking", async () => {
      const invoice = {
        id: "inv-conc-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-conc-1",
        invoiceId: invoice.id,
        amount: 500,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_conc_500",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [{ id: "pay_rzp_conc_1", status: "captured", method: "upi", amount: 50000 }],
      });

      // Execute two simultaneous reconciliation attempts
      const [resA, resB] = await Promise.all([
        reconcilePayment(invoice.id, ORG_A),
        reconcilePayment(invoice.id, ORG_A),
      ]);

      expect(resA.amountPaid).toBe(500);
      expect(resB.amountPaid).toBe(500);
      expect(resA.balanceDue).toBe(0);
      expect(resB.balanceDue).toBe(0);

      const inv = store.invoices.get(invoice.id);
      expect(Number(inv.paidAmount)).toBe(500);
      expect(Number(inv.balanceDue)).toBe(0);
      expect(inv.status).toBe(InvoiceStatus.PAID);
    });
  });

  describe("9. Invoice with no Payment records but status PAID", () => {
    it("preserves historical offline settlement and flags for review if uncertain (does NOT silently erase paidAmount)", async () => {
      const invoice = {
        id: "inv-historical-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("2500.00"),
        paidAmount: new Prisma.Decimal("2500.00"), // Legitimate historical settlement
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        isLegacyRecord: true,
        reconciliationNotes: "Historical legacy settlement prior to payment gateway",
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);
      // Zero payment records in store!

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.reconciled).toBe(false);
      expect(result.requiresReview).toBe(true);
      expect(result.amountPaid).toBe(2500);
      expect(result.balanceDue).toBe(0);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PAID);
      expect(result.warning).toContain("preserved");

      // Verify historical financial values are strictly preserved in store (NOT erased!)
      const updated = store.invoices.get(invoice.id);
      expect(Number(updated.paidAmount)).toBe(2500);
      expect(Number(updated.balanceDue)).toBe(0);
      expect(updated.status).toBe(InvoiceStatus.PAID);
      expect(updated.reconciliationStatus).toBe(ReconciliationStatus.DISCREPANCY);
      expect(updated.reconciliationNotes).toContain("Settlement preserved without payment records");
    });

    it("corrects confirmed ghost PAID status when confirmGhostReset is explicitly true: reverts paidAmount to 0 and recalculates balanceDue and status", async () => {
      const invoice = {
        id: "inv-ghost-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("2500.00"),
        paidAmount: new Prisma.Decimal("2500.00"), // Erroneous ghost balance
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        isLegacyRecord: false,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);
      // Zero payment records in store!

      const result = await reconcilePayment(invoice.id, ORG_A, undefined, { confirmGhostReset: true });

      expect(result.reconciled).toBe(true);
      expect(result.amountPaid).toBe(0);
      expect(result.balanceDue).toBe(2500);
      expect(result.invoiceStatus).toBe(InvoiceStatus.SENT);

      // Verify invoice corrected in store
      const updated = store.invoices.get(invoice.id);
      expect(Number(updated.paidAmount)).toBe(0);
      expect(Number(updated.balanceDue)).toBe(2500);
      expect(updated.status).toBe(InvoiceStatus.SENT);
      expect(updated.reconciliationNotes).toContain("Confirmed ghost settlement corrected");
    });

    it("throws 'No payment exists for this invoice.' when invoice has no payments and is not marked PAID", async () => {
      const invoice = {
        id: "inv-nopay-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("100.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("100.00"),
        status: InvoiceStatus.DRAFT,
        dueDate: new Date("2026-12-15"),
        createdAt: new Date(),
      };
      store.invoices.set(invoice.id, invoice);

      await expect(reconcilePayment(invoice.id, ORG_A)).rejects.toThrow("No payment exists for this invoice.");
    });
  });

  describe("10. Overdue invoice reconciliation", () => {
    it("preserves OVERDUE lifecycle: overdue invoice with no settled payments reverts to OVERDUE", async () => {
      const pastDueDate = new Date("2026-10-01"); // In the past!
      const invoice = {
        id: "inv-overdue-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("3000.00"),
        paidAmount: new Prisma.Decimal("3000.00"), // Erroneous ghost PAID
        balanceDue: new Prisma.Decimal("0.00"),
        status: InvoiceStatus.PAID,
        dueDate: pastDueDate,
        createdAt: new Date("2026-09-15"),
      };
      store.invoices.set(invoice.id, invoice);

      const result = await reconcilePayment(invoice.id, ORG_A, undefined, { confirmGhostReset: true });

      expect(result.amountPaid).toBe(0);
      expect(result.balanceDue).toBe(3000);
      expect(result.invoiceStatus).toBe(InvoiceStatus.OVERDUE);

      const updated = store.invoices.get(invoice.id);
      expect(updated.status).toBe(InvoiceStatus.OVERDUE);
    });

    it("overdue invoice receiving a partial payment transitions to PARTIALLY_PAID", async () => {
      const pastDueDate = new Date("2026-10-01");
      const invoice = {
        id: "inv-overdue-part",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("3000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("3000.00"),
        status: InvoiceStatus.OVERDUE,
        dueDate: pastDueDate,
        createdAt: new Date("2026-09-15"),
      };
      store.invoices.set(invoice.id, invoice);

      const payment = {
        id: "pay-overdue-part",
        invoiceId: invoice.id,
        amount: 1000,
        currency: "INR",
        status: PaymentStatus.CREATED,
        razorpayOrderId: "order_od_part_1000",
        createdAt: new Date(),
      };
      store.payments.set(payment.id, payment);

      mockRazorpay.orders.fetchPayments.mockResolvedValue({
        items: [{ id: "pay_rzp_od_1000", status: "captured", method: "card", amount: 100000 }],
      });

      const result = await reconcilePayment(invoice.id, ORG_A);

      expect(result.amountPaid).toBe(1000);
      expect(result.balanceDue).toBe(2000);
      expect(result.invoiceStatus).toBe(InvoiceStatus.PARTIALLY_PAID);

      const updated = store.invoices.get(invoice.id);
      expect(updated.status).toBe(InvoiceStatus.PARTIALLY_PAID);
    });
  });
});
