import express from "express";
import request from "supertest";
import { InvoiceStatus, PaymentEventSource, PaymentMethod, PaymentStatus, Prisma } from "@prisma/client";
import { AppError } from "../../src/shared/error";

// In-Memory Database Store simulating Prisma with unique constraint on Payment.idempotencyKey
interface StoreData {
  invoices: Map<string, any>;
  payments: Map<string, any>;
  paymentEvents: any[];
  auditLogs: any[];
}

let store: StoreData;

function initStore(): StoreData {
  return {
    invoices: new Map(),
    payments: new Map(),
    paymentEvents: [],
    auditLogs: [],
  };
}

const mockPrismaClient: any = {
  user: {
    findUnique: jest.fn(async (args: any) => ({
      id: args.where.id,
      isActive: true,
      isSuspended: false,
      organizationId: "org-test-alpha",
    })),
  },
  activity: {
    create: jest.fn(async () => ({})),
  },
  invoice: {
    findFirst: jest.fn(async (args: any) => {
      for (const inv of store.invoices.values()) {
        let match = true;
        if (args.where?.id && inv.id !== args.where.id) match = false;
        if (args.where?.organizationId && inv.organizationId !== args.where.organizationId) match = false;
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
        if (args.where?.id && p.id !== args.where.id) match = false;
        if (args.where?.idempotencyKey && p.idempotencyKey !== args.where.idempotencyKey) match = false;
        if (args.where?.razorpayOrderId && p.razorpayOrderId !== args.where.razorpayOrderId) match = false;
        if (args.where?.razorpayPaymentId && p.razorpayPaymentId !== args.where.razorpayPaymentId) match = false;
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
        if (args.where.status) results = results.filter((p) => p.status === args.where.status);
        if (args.where.id?.not) results = results.filter((p) => p.id !== args.where.id.not);
      }
      return results.map((p) => ({ ...p }));
    }),

    create: jest.fn(async (args: any) => {
      const id = args.data.id || `pmt-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const idempotencyKey = args.data.idempotencyKey ?? null;

      // Simulate database UNIQUE constraint on Payment.idempotencyKey
      if (idempotencyKey !== null) {
        for (const existing of store.payments.values()) {
          if (existing.idempotencyKey === idempotencyKey) {
            const err: any = new Error("Unique constraint failed on the fields: (`idempotencyKey`)");
            err.code = "P2002";
            err.meta = { target: ["idempotencyKey"] };
            throw err;
          }
        }
      }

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
          const updated = {
            ...p,
            ...args.data,
            paymentAttempts: (p.paymentAttempts || 1) + 1,
            updatedAt: new Date(),
          };
          store.payments.set(id, updated);
          count++;
        }
      }
      return { count };
    }),

    update: jest.fn(async (args: any) => {
      const p = store.payments.get(args.where.id);
      if (!p) throw new Error("Payment not found");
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
      const record = {
        id: `pe-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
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

  auditLog: {
    create: jest.fn(async (args: any) => {
      const record = {
        id: `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        ...args.data,
        createdAt: new Date(),
      };
      store.auditLogs.push(record);
      return { ...record };
    }),
    findMany: jest.fn(async (args: any) => {
      let results = [...store.auditLogs];
      if (args.where?.organizationId) {
        results = results.filter((a) => a.organizationId === args.where.organizationId);
      }
      if (args.where?.action) {
        results = results.filter((a) => a.action === args.where.action);
      }
      return results.map((a) => ({ ...a }));
    }),
  },

  $transaction: jest.fn(async (fn: any) => fn(mockPrismaClient)),
};

jest.mock("../../src/lib/prisma", () => ({
  prisma: mockPrismaClient,
}));

const mockGetCachedPermissions = jest.fn(async () => ["invoices.update", "invoices.view"]);
jest.mock("../../src/services/rbac/permissionCache.service", () => ({
  getCachedPermissions: (...args: any[]) => mockGetCachedPermissions(...args),
}));

import { recordManualPayment } from "../../src/services/finance/paymentCoordinator.service";
import { invoiceRouter } from "../../src/routes/finance/invoice";
import { requireAuth, requireOrganization, signAccessToken } from "../../src/middleware/auth";
import { errorHandler } from "../../src/middleware/errorHandler";
import { FinanceNotificationAdapter } from "../../src/services/notification/adapters/financeNotification.adapter";

const app = express();
app.use(express.json());
app.use("/finance/invoices", requireAuth, requireOrganization, invoiceRouter);
app.use(errorHandler);

describe("Stage 6D — Manual Payment Idempotency & Concurrency Safeguards", () => {
  const ORG_A = "org-test-alpha";
  const ORG_B = "org-test-bravo";

  beforeEach(() => {
    store = initStore();
    jest.clearAllMocks();
  });

  describe("1. Exact Replay Protection with External Reference", () => {
    it("returns original settlement with alreadySettled: true and 0 extra audit events on duplicate reference", async () => {
      store.invoices.set("inv-ref-1", {
        id: "inv-ref-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      const paymentInput = {
        invoiceId: "inv-ref-1",
        organizationId: ORG_A,
        amount: 400.0,
        method: "BANK_TRANSFER" as const,
        reference: "NEFT-TXN-100200",
        notes: "Bank transfer via NEFT",
        userId: "user-accountant-1",
      };

      // 1st submission
      const res1 = await recordManualPayment(paymentInput);
      expect(res1.alreadySettled).toBe(false);
      expect(res1.amountPaid).toBe(400);
      expect(res1.balanceDue).toBe(600);
      expect(res1.invoiceStatus).toBe(InvoiceStatus.PARTIALLY_PAID);
      expect(store.payments.size).toBe(1);
      expect(store.auditLogs).toHaveLength(1);
      expect(store.auditLogs[0].action).toBe("INVOICE_PAYMENT_RECORDED");

      // 2nd identical submission (exact retry/replay)
      const res2 = await recordManualPayment(paymentInput);
      expect(res2.alreadySettled).toBe(true);
      expect(res2.payment.id).toBe(res1.payment.id);
      expect(res2.amountPaid).toBe(400);
      expect(res2.balanceDue).toBe(600);

      // Financial invariant: Payment table count remains strictly 1
      expect(store.payments.size).toBe(1);
      // Invoice balances remain intact: 400 paid, 600 due
      const inv = store.invoices.get("inv-ref-1");
      expect(Number(inv.paidAmount)).toBe(400);
      expect(Number(inv.balanceDue)).toBe(600);
      // Audit log count remains strictly 1 (no spurious duplicate audit records)
      expect(store.auditLogs).toHaveLength(1);
    });
  });

  describe("2. Conflict Protection (Amount Mismatch & Invoice Mismatch)", () => {
    it("throws 409 Conflict if same idempotency key is submitted with a different amount", async () => {
      store.invoices.set("inv-mismatch-1", {
        id: "inv-mismatch-1",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
      });

      await recordManualPayment({
        invoiceId: "inv-mismatch-1",
        organizationId: ORG_A,
        amount: 300.0,
        idempotencyKey: "client-key-unique-99",
      });

      // Second attempt with differing amount for the same key
      await expect(
        recordManualPayment({
          invoiceId: "inv-mismatch-1",
          organizationId: ORG_A,
          amount: 500.0, // Conflict!
          idempotencyKey: "client-key-unique-99",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 409,
          message: expect.stringContaining("Payment amount (₹500) does not match previously recorded amount (₹300)"),
        })
      );
    });

    it("throws 409 Conflict if same idempotency key is used for a different invoice", async () => {
      store.invoices.set("inv-alpha", {
        id: "inv-alpha",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });
      store.invoices.set("inv-bravo", {
        id: "inv-bravo",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      await recordManualPayment({
        invoiceId: "inv-alpha",
        organizationId: ORG_A,
        amount: 200.0,
        idempotencyKey: "shared-key-test",
      });

      await expect(
        recordManualPayment({
          invoiceId: "inv-bravo", // Different invoice!
          organizationId: ORG_A,
          amount: 200.0,
          idempotencyKey: "shared-key-test",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 409,
          message: expect.stringContaining("Key was already used for a different invoice"),
        })
      );
    });
  });

  describe("3. Concurrent Execution & Database P2002 Race Handling", () => {
    it("safely handles concurrent requests racing on database unique constraint outside failed transaction", async () => {
      store.invoices.set("inv-race", {
        id: "inv-race",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1500.00"),
        status: InvoiceStatus.SENT,
      });

      const payload = {
        invoiceId: "inv-race",
        organizationId: ORG_A,
        amount: 750.0,
        method: "BANK_TRANSFER" as const,
        reference: "RTGS-RACE-8888",
        userId: "user-race-test",
      };

      // Execute two requests concurrently
      const [res1, res2] = await Promise.all([
        recordManualPayment(payload),
        recordManualPayment(payload),
      ]);

      const freshSettlements = [res1, res2].filter((r) => !r.alreadySettled);
      const replayedSettlements = [res1, res2].filter((r) => r.alreadySettled);

      // Exactly one was the primary writer, the other resolved via outside-transaction P2002 resolution
      expect(freshSettlements).toHaveLength(1);
      expect(replayedSettlements).toHaveLength(1);

      // Both returned identical settlement data and identical payment id
      expect(res1.payment.id).toBe(res2.payment.id);
      expect(res1.amountPaid).toBe(750);
      expect(res1.balanceDue).toBe(750);

      // Invariant: Exactly one Payment record created, invoice deducted exactly once
      expect(store.payments.size).toBe(1);
      const invoice = store.invoices.get("inv-race");
      expect(Number(invoice.paidAmount)).toBe(750);
      expect(Number(invoice.balanceDue)).toBe(750);
      expect(store.auditLogs).toHaveLength(1);
    });
  });

  describe("4. Simulated Network Timeout & Retry Safety", () => {
    it("returns original settlement without double-settlement after a client timeout retry", async () => {
      store.invoices.set("inv-timeout", {
        id: "inv-timeout",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("2000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("2000.00"),
        status: InvoiceStatus.SENT,
      });

      const requestPayload = {
        invoiceId: "inv-timeout",
        organizationId: ORG_A,
        amount: 1000.0,
        method: "CHEQUE" as const,
        reference: "CHQ-TIMEOUT-9999",
      };

      // 1. First attempt completes server-side
      const firstRes = await recordManualPayment(requestPayload);
      expect(firstRes.amountPaid).toBe(1000);
      expect(firstRes.balanceDue).toBe(1000);

      // 2. Client experienced a timeout reading response and retries with exact same payload
      const retryRes = await recordManualPayment(requestPayload);
      expect(retryRes.alreadySettled).toBe(true);
      expect(retryRes.payment.id).toBe(firstRes.payment.id);
      expect(retryRes.amountPaid).toBe(1000);
      expect(retryRes.balanceDue).toBe(1000);

      // Balances and payments strictly uncorrupted
      expect(store.payments.size).toBe(1);
      expect(store.auditLogs).toHaveLength(1);
    });
  });

  describe("5. Multi-Tenant Organization Isolation", () => {
    it("ensures identical payment references in different organizations do not collide", async () => {
      const commonRef = "HDFC-CHQ-COMMON-001";

      store.invoices.set("inv-org-a", {
        id: "inv-org-a",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("800.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("800.00"),
        status: InvoiceStatus.SENT,
      });

      store.invoices.set("inv-org-b", {
        id: "inv-org-b",
        organizationId: ORG_B,
        totalAmount: new Prisma.Decimal("800.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("800.00"),
        status: InvoiceStatus.SENT,
      });

      const resA = await recordManualPayment({
        invoiceId: "inv-org-a",
        organizationId: ORG_A,
        amount: 800.0,
        reference: commonRef,
      });

      const resB = await recordManualPayment({
        invoiceId: "inv-org-b",
        organizationId: ORG_B,
        amount: 800.0,
        reference: commonRef,
      });

      expect(resA.alreadySettled).toBe(false);
      expect(resB.alreadySettled).toBe(false);
      expect(resA.payment.id).not.toBe(resB.payment.id);
      expect(resA.payment.idempotencyKey).toBe(`${ORG_A}:manual_pay:inv_inv-org-a:ref_${commonRef}`);
      expect(resB.payment.idempotencyKey).toBe(`${ORG_B}:manual_pay:inv_inv-org-b:ref_${commonRef}`);
      expect(store.payments.size).toBe(2);
    });

    it("enforces tenant isolation: rejects access when an org attempts to mutate another org's invoice", async () => {
      store.invoices.set("inv-org-a-priv", {
        id: "inv-org-a-priv",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("500.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("500.00"),
        status: InvoiceStatus.SENT,
      });

      await recordManualPayment({
        invoiceId: "inv-org-a-priv",
        organizationId: ORG_A,
        amount: 500.0,
        idempotencyKey: "org-a-secret-key",
      });

      // Org B attempts to submit payment against Org A's invoice
      await expect(
        recordManualPayment({
          invoiceId: "inv-org-a-priv",
          organizationId: ORG_B,
          amount: 500.0,
          idempotencyKey: "org-a-secret-key",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 404,
          message: expect.stringContaining("Invoice not found"),
        })
      );
    });

    it("rejects cross-organization access with 403 Forbidden if a payment record belongs to another organization", async () => {
      // Simulate cross-tenant collision detection:
      // A payment in store has an idempotencyKey matching Org B's namespace, but its invoice belongs to Org A
      const foreignKey = `${ORG_B}:manual_pay:cross-org-attempt`;
      store.payments.set("pmt-foreign", {
        id: "pmt-foreign",
        invoiceId: "inv-foreign-1",
        idempotencyKey: foreignKey,
        amount: 300,
        status: PaymentStatus.PAID,
        organizationId: ORG_A,
        invoice: {
          id: "inv-foreign-1",
          organizationId: ORG_A, // Foreign organization!
          paidAmount: 300,
          balanceDue: 0,
          status: InvoiceStatus.PAID,
        },
      });

      await expect(
        recordManualPayment({
          invoiceId: "inv-foreign-1",
          organizationId: ORG_B,
          amount: 300.0,
          idempotencyKey: "cross-org-attempt",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 403,
          message: expect.stringContaining("Access denied: Payment belongs to another organization"),
        })
      );
    });
  });

  describe("6. Cash Payments Handling", () => {
    it("allows multiple legitimate separate cash payments without references up to invoice balanceDue", async () => {
      store.invoices.set("inv-cash-multi", {
        id: "inv-cash-multi",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
      });

      // 1st cash payment: ₹300
      const pay1 = await recordManualPayment({
        invoiceId: "inv-cash-multi",
        organizationId: ORG_A,
        amount: 300.0,
        method: "CASH",
        // No reference, no idempotency key
      });

      expect(pay1.alreadySettled).toBe(false);
      expect(pay1.amountPaid).toBe(300);
      expect(pay1.balanceDue).toBe(700);
      expect(pay1.invoiceStatus).toBe(InvoiceStatus.PARTIALLY_PAID);

      // 2nd distinct cash payment: ₹400
      const pay2 = await recordManualPayment({
        invoiceId: "inv-cash-multi",
        organizationId: ORG_A,
        amount: 400.0,
        method: "CASH",
        // No reference, no idempotency key
      });

      expect(pay2.alreadySettled).toBe(false);
      expect(pay2.amountPaid).toBe(700);
      expect(pay2.balanceDue).toBe(300);
      expect(pay2.invoiceStatus).toBe(InvoiceStatus.PARTIALLY_PAID);

      // Both distinct cash payments are preserved in store
      expect(store.payments.size).toBe(2);
      expect(store.auditLogs).toHaveLength(2);
    });

    it("deduplicates cash payments on retry when client provides an explicit Idempotency-Key", async () => {
      store.invoices.set("inv-cash-idemp", {
        id: "inv-cash-idemp",
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
      });

      const clientKey = "cash-pos-txn-2026-001";

      const pay1 = await recordManualPayment({
        invoiceId: "inv-cash-idemp",
        organizationId: ORG_A,
        amount: 500.0,
        method: "CASH",
        idempotencyKey: clientKey,
      });

      expect(pay1.alreadySettled).toBe(false);
      expect(pay1.amountPaid).toBe(500);
      expect(pay1.balanceDue).toBe(500);

      // Retry with same client key
      const pay2 = await recordManualPayment({
        invoiceId: "inv-cash-idemp",
        organizationId: ORG_A,
        amount: 500.0,
        method: "CASH",
        idempotencyKey: clientKey,
      });

      expect(pay2.alreadySettled).toBe(true);
      expect(pay2.payment.id).toBe(pay1.payment.id);
      expect(store.payments.size).toBe(1);
      expect(store.auditLogs).toHaveLength(1);
    });
  });

  describe("7. Input Validation Safeguards", () => {
    it("rejects non-positive amounts with 400 Bad Request", async () => {
      await expect(
        recordManualPayment({
          invoiceId: "inv-1",
          organizationId: ORG_A,
          amount: -50,
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("positive number"),
        })
      );

      await expect(
        recordManualPayment({
          invoiceId: "inv-1",
          organizationId: ORG_A,
          amount: 0,
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("positive number"),
        })
      );
    });

    it("rejects missing invoiceId or organizationId with 400 Bad Request", async () => {
      await expect(
        recordManualPayment({
          invoiceId: "",
          organizationId: ORG_A,
          amount: 100,
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("invoiceId is required"),
        })
      );

      await expect(
        recordManualPayment({
          invoiceId: "inv-1",
          organizationId: "",
          amount: 100,
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("organizationId is required"),
        })
      );
    });
  });

  describe("8. HTTP Route Integration (POST /finance/invoices/:id/record-payment)", () => {
    it("deduplicates requests providing Idempotency-Key HTTP header and prevents duplicate timeline activity", async () => {
      const invoiceId = "inv-route-idemp";
      store.invoices.set(invoiceId, {
        id: invoiceId,
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      const token = signAccessToken({ userId: "user-cfo-1", role: "CFO", organizationId: ORG_A });
      const auth = { Authorization: `Bearer ${token}` };
      const notifySpy = jest.spyOn(FinanceNotificationAdapter, "notifyPaymentReceived").mockResolvedValue({} as any);

      // First HTTP call
      const res1 = await request(app)
        .post(`/finance/invoices/${invoiceId}/record-payment`)
        .set(auth)
        .set("Idempotency-Key", "http-key-999")
        .send({
          amount: 500,
          method: "BANK_TRANSFER",
          reference: "HTTP-REF-001",
        })
        .expect(200);

      expect(res1.body.success).toBe(true);
      expect(res1.body.data.alreadySettled).toBe(false);
      expect(res1.body.data.amountPaid).toBe(500);
      expect(res1.body.data.balanceDue).toBe(500);
      expect(notifySpy).toHaveBeenCalledTimes(1);

      // Second HTTP call with same Idempotency-Key header
      const res2 = await request(app)
        .post(`/finance/invoices/${invoiceId}/record-payment`)
        .set(auth)
        .set("Idempotency-Key", "http-key-999")
        .send({
          amount: 500,
          method: "BANK_TRANSFER",
          reference: "HTTP-REF-001",
        })
        .expect(200);

      expect(res2.body.success).toBe(true);
      expect(res2.body.data.alreadySettled).toBe(true);
      expect(res2.body.message).toContain("Payment was already recorded (idempotent replay)");
      expect(res2.body.data.payment.id).toBe(res1.body.data.payment.id);

      // Verify no duplicate notification was dispatched on duplicate call
      expect(notifySpy).toHaveBeenCalledTimes(1);
    });

    it("returns 409 Conflict when Idempotency-Key is reused with a conflicting payment amount", async () => {
      const invoiceId = "inv-route-conflict";
      store.invoices.set(invoiceId, {
        id: invoiceId,
        organizationId: ORG_A,
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        status: InvoiceStatus.SENT,
        dueDate: new Date("2026-12-31"),
      });

      const token = signAccessToken({ userId: "user-cfo-1", role: "CFO", organizationId: ORG_A });
      const auth = { Authorization: `Bearer ${token}` };

      // First call
      await request(app)
        .post(`/finance/invoices/${invoiceId}/record-payment`)
        .set(auth)
        .set("Idempotency-Key", "http-key-conflict")
        .send({ amount: 400 })
        .expect(200);

      // Second call with conflicting amount
      const resConflict = await request(app)
        .post(`/finance/invoices/${invoiceId}/record-payment`)
        .set(auth)
        .set("Idempotency-Key", "http-key-conflict")
        .send({ amount: 600 })
        .expect(409);

      expect(resConflict.body.message).toContain("does not match previously recorded amount");
    });
  });
});
