import express from "express";
import request from "supertest";
import crypto from "crypto";
import { InvoiceStatus, PaymentEventSource, PaymentMethod, PaymentStatus } from "@prisma/client";
import { scrubSensitiveMetadata } from "../../src/shared/utils/metadataScrubber";
import * as XLSX from "xlsx";

// Setup Mock Prisma Store
interface TestStore {
  invoices: Map<string, any>;
  payments: Map<string, any>;
  paymentEvents: any[];
  expenses: Map<string, any>;
  financeExpenses: Map<string, any>;
  revenues: any[];
  auditLogs: any[];
}

let store: TestStore;

function resetStore(): TestStore {
  return {
    invoices: new Map(),
    payments: new Map(),
    paymentEvents: [],
    expenses: new Map(),
    financeExpenses: new Map(),
    revenues: [],
    auditLogs: [],
  };
}

const mockPrisma: any = {
  user: {
    findUnique: jest.fn(async (args: any) => ({
      id: args.where.id,
      isActive: true,
      isSuspended: false,
      organizationId: "org-alpha",
    })),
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
            res.payments = Array.from(store.payments.values()).filter((p) => p.invoiceId === inv.id);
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
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.invoices.values());
      if (args.where) {
        if (args.where.organizationId) {
          results = results.filter((inv) => inv.organizationId === args.where.organizationId);
        }
        if (args.where.reconciliationStatus) {
          results = results.filter((inv) => inv.reconciliationStatus === args.where.reconciliationStatus);
        }
        if (args.where.status?.in) {
          results = results.filter((inv) => args.where.status.in.includes(inv.status));
        }
      }
      return results.map((inv) => ({ ...inv }));
    }),
    count: jest.fn(async (args: any) => {
      let count = 0;
      for (const inv of store.invoices.values()) {
        let match = true;
        if (args.where?.organizationId && inv.organizationId !== args.where.organizationId) match = false;
        if (args.where?.reconciliationStatus && inv.reconciliationStatus !== args.where.reconciliationStatus) match = false;
        if (args.where?.status?.in && !args.where.status.in.includes(inv.status)) match = false;
        if (args.where?.status?.not && inv.status === args.where.status.not) match = false;
        if (match) count++;
      }
      return count;
    }),
    update: jest.fn(async (args: any) => {
      const inv = store.invoices.get(args.where.id);
      if (!inv) throw new Error("Invoice not found");
      const updated = { ...inv, ...args.data, updatedAt: new Date() };
      store.invoices.set(inv.id, updated);
      return { ...updated };
    }),
  },
  payment: {
    findFirst: jest.fn(async (args: any) => {
      for (const p of store.payments.values()) {
        let match = true;
        if (args.where?.id && p.id !== args.where.id) match = false;
        if (args.where?.razorpayOrderId && p.razorpayOrderId !== args.where.razorpayOrderId) match = false;
        if (args.where?.razorpayPaymentId && p.razorpayPaymentId !== args.where.razorpayPaymentId) match = false;
        if (args.where?.idempotencyKey && p.idempotencyKey !== args.where.idempotencyKey) match = false;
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
      for (const p of store.payments.values()) {
        if (args.where?.id && p.id === args.where.id) {
          const res = { ...p };
          if (args.include?.invoice) {
            res.invoice = store.invoices.get(p.invoiceId) ? { ...store.invoices.get(p.invoiceId) } : undefined;
          }
          return res;
        }
        if (args.where?.razorpayOrderId && p.razorpayOrderId === args.where.razorpayOrderId) {
          const res = { ...p };
          if (args.include?.invoice) {
            res.invoice = store.invoices.get(p.invoiceId) ? { ...store.invoices.get(p.invoiceId) } : undefined;
          }
          return res;
        }
      }
      return null;
    }),
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.payments.values());
      if (args.where) {
        if (args.where.invoice?.organizationId) {
          results = results.filter((p) => {
            const inv = store.invoices.get(p.invoiceId);
            return inv && inv.organizationId === args.where.invoice.organizationId;
          });
        }
        if (args.where.status?.in) {
          results = results.filter((p) => args.where.status.in.includes(p.status));
        }
      }
      return results.map((p) => ({
        ...p,
        events: store.paymentEvents.filter((e) => e.paymentId === p.id),
      }));
    }),
    update: jest.fn(async (args: any) => {
      const p = store.payments.get(args.where.id);
      if (!p) throw new Error("Payment not found");
      const updated = { ...p, ...args.data, updatedAt: new Date() };
      store.payments.set(p.id, updated);
      return { ...updated };
    }),
    create: jest.fn(async (args: any) => {
      const id = args.data.id || `pmt-${Date.now()}`;
      const p = { id, ...args.data, createdAt: new Date() };
      store.payments.set(id, p);
      return { ...p };
    }),
  },
  paymentEvent: {
    create: jest.fn(async (args: any) => {
      const event = { id: `evt-${Date.now()}`, ...args.data, createdAt: new Date() };
      store.paymentEvents.push(event);
      return event;
    }),
    findMany: jest.fn(async (args: any) => {
      let results = store.paymentEvents;
      if (args.where?.paymentId) {
        results = results.filter((e) => e.paymentId === args.where.paymentId);
      }
      return results;
    }),
  },
  paymentWebhookEvent: {
    create: jest.fn(async (args: any) => ({
      id: `pwe-${Date.now()}`,
      ...args.data,
      createdAt: new Date(),
    })),
    update: jest.fn(async (args: any) => ({
      ...args.data,
      updatedAt: new Date(),
    })),
  },
  activity: {
    create: jest.fn(async () => ({})),
  },
  expense: {
    findFirst: jest.fn(async (args: any) => {
      for (const e of store.expenses.values()) {
        if (args.where?.externalId && e.externalId === args.where.externalId) {
          return { ...e };
        }
      }
      return null;
    }),
    create: jest.fn(async (args: any) => {
      const id = args.data.id || `exp-${Date.now()}-${Math.random()}`;
      const e = { id, ...args.data, createdAt: new Date() };
      store.expenses.set(id, e);
      return { ...e };
    }),
    aggregate: jest.fn(async (args: any) => {
      let sum = 0;
      for (const e of store.expenses.values()) {
        if (args.where?.organizationId && e.organizationId !== args.where.organizationId) continue;
        sum += Number(e.amount || 0);
      }
      return { _sum: { amount: sum } };
    }),
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.expenses.values());
      if (args.where?.organizationId) {
        results = results.filter((e) => e.organizationId === args.where.organizationId);
      }
      return results;
    }),
  },
  financeExpense: {
    aggregate: jest.fn(async (args: any) => {
      let sum = 0;
      for (const fe of store.financeExpenses.values()) {
        if (args.where?.organizationId && fe.organizationId !== args.where.organizationId) continue;
        if (args.where?.status?.in && !args.where.status.in.includes(fe.status)) continue;
        sum += Number(fe.amount || 0);
      }
      return { _sum: { amount: sum } };
    }),
    count: jest.fn(async (args: any) => {
      let count = 0;
      for (const fe of store.financeExpenses.values()) {
        if (args.where?.organizationId && fe.organizationId !== args.where.organizationId) continue;
        if (args.where?.status && fe.status !== args.where.status) continue;
        count++;
      }
      return count;
    }),
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.financeExpenses.values());
      if (args.where?.organizationId) {
        results = results.filter((fe) => fe.organizationId === args.where.organizationId);
      }
      if (args.where?.status?.in) {
        results = results.filter((fe) => args.where.status.in.includes(fe.status));
      }
      return results;
    }),
  },
  revenue: {
    aggregate: jest.fn(async (args: any) => {
      let sum = 0;
      for (const r of store.revenues) {
        if (args.where?.organizationId && r.organizationId !== args.where.organizationId) continue;
        sum += Number(r.amount || 0);
      }
      return { _sum: { amount: sum } };
    }),
    findMany: jest.fn(async (args: any) => {
      let results = store.revenues;
      if (args.where?.organizationId) {
        results = results.filter((r) => r.organizationId === args.where.organizationId);
      }
      return results;
    }),
    create: jest.fn(async (args: any) => {
      const r = { id: `rev-${Date.now()}`, ...args.data };
      store.revenues.push(r);
      return r;
    }),
  },
  auditLog: {
    create: jest.fn(async (args: any) => {
      const entry = { id: `log-${Date.now()}`, ...args.data, createdAt: new Date() };
      store.auditLogs.push(entry);
      return entry;
    }),
    findMany: jest.fn(async () => store.auditLogs),
  },
  fileUpload: {
    update: jest.fn(async (args: any) => args.data),
  },
  $transaction: jest.fn(async (callback: any) => {
    return callback(mockPrisma);
  }),
};

// Mock prisma lib
jest.mock("../../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));

// Mock Razorpay SDK
jest.mock("razorpay", () => {
  return jest.fn().mockImplementation(() => ({
    orders: {
      fetchPayments: jest.fn(async () => ({ items: [] })),
    },
  }));
});

// Mock notification service
jest.mock("../../src/services/notification/eventIngestion.service", () => ({
  ingestNotificationEvent: jest.fn(async () => ({ success: true })),
}));

// Mock RBAC permission check service to allow authorized roles in test suite
jest.mock("../../src/services/rbac/requirePermission.service", () => ({
  hasPermission: jest.fn(async () => true),
  hasAnyPermission: jest.fn(async () => true),
  hasAllPermissions: jest.fn(async () => true),
  getUserPermissions: jest.fn(async () => ["*"]),
}));

// Mock logger to avoid test stdout clutter
jest.mock("../../src/shared/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// Import payment routes and controllers
import { paymentRouter } from "../../src/routes/payment";
import { expenseRouter } from "../../src/routes/finance/expense";
import { reportingRouter } from "../../src/routes/finance/reporting";
import { reportsRouter } from "../../src/routes/reports";
import { invoiceRouter } from "../../src/routes/finance/invoice";
import { getCashVsAccrualReport } from "../../src/services/finance/reportingService";
import { processUploadedFile } from "../../src/services/uploadProcessorService";
import { signAccessToken } from "../../src/middleware/auth";
import { errorHandler } from "../../src/middleware/errorHandler";

const WEBHOOK_SECRET = "test-webhook-secret";

describe("Stage 6E — Financial Integrity & Operational Observability Tests", () => {
  let app: express.Application;
  let authToken: string;

  beforeEach(() => {
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    store = resetStore();
    jest.clearAllMocks();

    authToken = signAccessToken({
      userId: "usr-admin-1",
      role: "ADMIN",
      organizationId: "org-alpha",
    });

    app = express();

    // 1. Webhook endpoint mounted with express.raw before express.json
    app.use(
      "/payments/webhook",
      express.raw({
        type: "application/json",
      })
    );

    app.use(express.json());

    // Inject mock user and organization into res.locals / req.user
    app.use((req, res, next) => {
      (req as any).user = {
        userId: "usr-admin-1",
        organizationId: "org-alpha",
        role: "ADMIN",
      };
      res.locals.requestId = "req-test-123";
      next();
    });

    app.use("/payments", paymentRouter);
    app.use("/finance/invoices", invoiceRouter);
    app.use("/finance/expenses", expenseRouter);
    app.use("/finance/reports", reportingRouter);
    app.use("/reports", reportsRouter);
    app.use(errorHandler);
  });

  const sendWebhook = (payload: any) => {
    const body = JSON.stringify(payload);
    const signature = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(body)
      .digest("hex");

    return request(app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", signature)
      .set("X-Razorpay-Event-Id", `wh-${Date.now()}`)
      .send(body);
  };

  describe("1. Metadata Scrubber (F-07: Sensitive Audit & Event Redaction)", () => {
    it("redacts sensitive keys including password, token, secret, creditcard, cvv, pin, ssn", () => {
      const sensitiveInput = {
        invoiceId: "inv-001",
        amount: 2500,
        password: "supersecretpassword",
        authToken: "secret-token-value",
        creditCard: "4111-2222-3333-4444",
        cvv: "123",
        nested: {
          clientSecret: "client-sec-xyz",
          apiKey: "key_live_998877",
          safeField: "safe-data",
        },
      };

      const scrubbed = scrubSensitiveMetadata(sensitiveInput);

      expect(scrubbed.invoiceId).toBe("inv-001");
      expect(scrubbed.amount).toBe(2500);
      expect(scrubbed.password).toBe("[REDACTED]");
      expect(scrubbed.authToken).toBe("[REDACTED]");
      expect(scrubbed.creditCard).toBe("[REDACTED]");
      expect(scrubbed.cvv).toBe("[REDACTED]");
      expect(scrubbed.nested.clientSecret).toBe("[REDACTED]");
      expect(scrubbed.nested.apiKey).toBe("[REDACTED]");
      expect(scrubbed.nested.safeField).toBe("safe-data");
    });

    it("redacts embedded credit card numbers and JWTs in arbitrary strings", () => {
      const input = {
        note: "Customer paid with card 4111222233334444 on terminal 1",
        jwtString: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c",
        authString: "Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdef",
      };

      const scrubbed = scrubSensitiveMetadata(input);

      expect(scrubbed.note).toContain("[REDACTED_CARD]");
      expect(scrubbed.jwtString).toBe("[REDACTED_TOKEN]");
      expect(scrubbed.authString).toContain("[REDACTED_TOKEN]");
    });
  });

  describe("2. Webhook Payment Hardening (F-01 & F-08)", () => {
    it("returns 404 and NEVER marks invoice PAID when payment does not exist", async () => {
      store.invoices.set("inv-100", {
        id: "inv-100",
        organizationId: "org-alpha",
        status: InvoiceStatus.SENT,
        totalAmount: 1000,
        paidAmount: 0,
        balanceDue: 1000,
      });

      const response = await sendWebhook({
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: "pay_unknown_999",
              order_id: "order_unknown_999",
              amount: 100000, // 1000 INR
              status: "captured",
              notes: { invoiceId: "inv-100" },
            },
          },
        },
      });

      expect(response.status).toBe(404);
      expect(response.body.message).toContain("Payment order not found");

      // Verify invoice was NOT updated to PAID
      const invoice = store.invoices.get("inv-100");
      expect(invoice.status).toBe(InvoiceStatus.SENT);
      expect(invoice.paidAmount).toBe(0);
      expect(invoice.balanceDue).toBe(1000);
    });

    it("returns 409 Conflict and NEVER marks invoice PAID when payment invoiceId mismatches webhook invoiceId", async () => {
      store.invoices.set("inv-target", {
        id: "inv-target",
        organizationId: "org-alpha",
        status: InvoiceStatus.SENT,
        totalAmount: 500,
        paidAmount: 0,
        balanceDue: 500,
      });

      store.payments.set("pmt-existing", {
        id: "pmt-existing",
        invoiceId: "inv-other-different", // Different invoice!
        razorpayOrderId: "order_mismatch_123",
        status: PaymentStatus.PENDING,
        amount: 500,
      });

      const response = await sendWebhook({
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: "pay_captured_123",
              order_id: "order_mismatch_123",
              amount: 50000,
              status: "captured",
              notes: { invoiceId: "inv-target" },
            },
          },
        },
      });

      expect(response.status).toBe(409);
      expect(response.body.message).toContain("Payment order is assigned to a different invoice");

      // Verify target invoice remains unchanged
      const targetInv = store.invoices.get("inv-target");
      expect(targetInv.status).toBe(InvoiceStatus.SENT);
      expect(targetInv.paidAmount).toBe(0);
    });

    it("handles payment.failed webhook by recording failureReason and immutable PaymentEvent", async () => {
      store.payments.set("pmt-to-fail", {
        id: "pmt-to-fail",
        invoiceId: "inv-target",
        razorpayOrderId: "order_fail_789",
        status: PaymentStatus.PENDING,
        amount: 300,
      });

      const response = await sendWebhook({
        event: "payment.failed",
        payload: {
          payment: {
            entity: {
              id: "pay_failed_789",
              order_id: "order_fail_789",
              amount: 30000,
              status: "failed",
              error_code: "BAD_REQUEST_ERROR",
              error_description: "Card has insufficient funds",
              notes: { invoiceId: "inv-target" },
            },
          },
        },
      });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);

      // Verify payment was updated with failureReason
      const payment = store.payments.get("pmt-to-fail");
      expect(payment.failureReason).toBe("Card has insufficient funds");

      // Verify immutable PaymentEvent was recorded with FAILED status and WEBHOOK source
      const failedEvents = store.paymentEvents.filter((e) => e.paymentId === "pmt-to-fail");
      expect(failedEvents.length).toBeGreaterThan(0);
      const lastEvent = failedEvents[failedEvents.length - 1];
      expect(lastEvent.status).toBe(PaymentStatus.FAILED);
      expect(lastEvent.source).toBe(PaymentEventSource.WEBHOOK);
      expect(lastEvent.metadata.errorDescription).toBe("Card has insufficient funds");
    });
  });

  describe("3. Reconciliation Discrepancy Filtering & Visibility (F-09 & F-11)", () => {
    it("GET /finance/invoices/get-invoices filters by reconciliationStatus=DISCREPANCY", async () => {
      store.invoices.set("inv-ok", {
        id: "inv-ok",
        organizationId: "org-alpha",
        status: InvoiceStatus.PAID,
        reconciliationStatus: "MATCHED",
        totalAmount: 1000,
        paidAmount: 1000,
        balanceDue: 0,
      });

      store.invoices.set("inv-disc", {
        id: "inv-disc",
        organizationId: "org-alpha",
        status: InvoiceStatus.PARTIALLY_PAID,
        reconciliationStatus: "DISCREPANCY",
        reconciliationNotes: "Gateway shows ₹1000 paid but ledger recorded ₹500",
        totalAmount: 1000,
        paidAmount: 500,
        balanceDue: 500,
      });

      const response = await request(app)
        .get("/finance/invoices/get-invoices?reconciliationStatus=DISCREPANCY")
        .set("Authorization", `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBe(1);
      expect(response.body[0].id).toBe("inv-disc");
      expect(response.body[0].reconciliationStatus).toBe("DISCREPANCY");
    });

    it("GET /payments/dashboard returns reconciliationDiscrepanciesCount", async () => {
      store.invoices.set("inv-disc-1", {
        id: "inv-disc-1",
        organizationId: "org-alpha",
        reconciliationStatus: "DISCREPANCY",
      });
      store.invoices.set("inv-disc-2", {
        id: "inv-disc-2",
        organizationId: "org-alpha",
        reconciliationStatus: "DISCREPANCY",
      });
      store.invoices.set("inv-clean", {
        id: "inv-clean",
        organizationId: "org-alpha",
        reconciliationStatus: "MATCHED",
      });

      const response = await request(app)
        .get("/payments/dashboard")
        .set("Authorization", `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.data.reconciliationDiscrepanciesCount).toBe(2);
    });
  });

  describe("4. Error Masking & Information Leakage Prevention (F-05 & F-10)", () => {
    it("POST /reports/generate returns 400 for invalid entity without stack trace", async () => {
      const response = await request(app)
        .post("/reports/generate")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          entity: "unsupported_unknown_entity",
          format: "csv",
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toBe("Invalid entity");
    });

    it("POST /reports/generate masks internal runtime errors with generic message", async () => {
      mockPrisma.lead = {
        findMany: jest.fn().mockRejectedValue(new Error("Database connection timed out at 10.0.0.1:5432")),
      };

      const response = await request(app)
        .post("/reports/generate")
        .set("Authorization", `Bearer ${authToken}`)
        .send({
          entity: "leads",
          format: "csv",
        });

      expect(response.status).toBe(500);
      expect(response.body.error).toBe("Failed to generate report");
      // Must not leak internal host/IP or DB error details
      expect(response.body.details).toBeUndefined();
      expect(response.body.stack).toBeUndefined();
    });
  });

  describe("5. Expense Dashboard Consolidation & Draft Filtering (F-02 & F-03)", () => {
    it("GET /finance/expenses/dashboard consolidates external & internal expenses and excludes DRAFT invoices", async () => {
      // Add external expenses (e.g. uploaded bank feeds)
      store.expenses.set("ext-1", {
        id: "ext-1",
        organizationId: "org-alpha",
        amount: 1500,
      });
      store.expenses.set("ext-2", {
        id: "ext-2",
        organizationId: "org-alpha",
        amount: 500,
      });

      // Add internal FinanceExpenses (1 APPROVED, 1 REIMBURSED, 1 PENDING, 1 REJECTED)
      store.financeExpenses.set("fe-app", {
        id: "fe-app",
        organizationId: "org-alpha",
        status: "APPROVED",
        amount: 800,
      });
      store.financeExpenses.set("fe-reimb", {
        id: "fe-reimb",
        organizationId: "org-alpha",
        status: "REIMBURSED",
        amount: 200,
      });
      store.financeExpenses.set("fe-pend", {
        id: "fe-pend",
        organizationId: "org-alpha",
        status: "PENDING",
        amount: 400,
      });

      // Invoices: 1 DRAFT (must be excluded), 1 SENT, 1 PARTIALLY_PAID, 1 PAID (excluded because paid)
      store.invoices.set("inv-draft", {
        id: "inv-draft",
        organizationId: "org-alpha",
        status: "DRAFT",
      });
      store.invoices.set("inv-sent", {
        id: "inv-sent",
        organizationId: "org-alpha",
        status: "SENT",
      });
      store.invoices.set("inv-partial", {
        id: "inv-partial",
        organizationId: "org-alpha",
        status: "PARTIALLY_PAID",
      });
      store.invoices.set("inv-paid", {
        id: "inv-paid",
        organizationId: "org-alpha",
        status: "PAID",
      });

      const response = await request(app)
        .get("/finance/expenses/dashboard")
        .set("Authorization", `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      // External total: 1500 + 500 = 2000
      expect(response.body.externalExpensesTotal).toBe(2000);
      // Internal approved + reimbursed total: 800 + 200 = 1000
      expect(response.body.internalExpensesTotal).toBe(1000);
      // Consolidated totalExpenses: 2000 + 1000 = 3000
      expect(response.body.totalExpenses).toBe(3000);
      // Outstanding invoices excludes DRAFT and PAID: only SENT and PARTIALLY_PAID (2)
      expect(response.body.outstandingInvoices).toBe(2);
      expect(response.body.pendingExpenses).toBe(1);
      expect(response.body.approvedExpenses).toBe(1);
      expect(response.body.reimbursedExpenses).toBe(1);
    });
  });

  describe("6. Cash vs Accrual Report & Invoiced Variance (F-06)", () => {
    it("computes invoicedRevenue, cashCollected, outstandingReceivables, and accrualRevenue with variance", async () => {
      // Invoices: SENT (balance 1000), PARTIALLY_PAID (total 2000, paid 1000, balance 1000), PAID (total 1500, paid 1500, balance 0)
      store.invoices.set("inv-s", {
        id: "inv-s",
        organizationId: "org-alpha",
        status: "SENT",
        totalAmount: 1000,
        paidAmount: 0,
        balanceDue: 1000,
      });
      store.invoices.set("inv-p", {
        id: "inv-p",
        organizationId: "org-alpha",
        status: "PARTIALLY_PAID",
        totalAmount: 2000,
        paidAmount: 1000,
        balanceDue: 1000,
      });
      store.invoices.set("inv-paid", {
        id: "inv-paid",
        organizationId: "org-alpha",
        status: "PAID",
        totalAmount: 1500,
        paidAmount: 1500,
        balanceDue: 0,
      });

      // Payments: 1 paid 1000 with 100 refund event -> net cash 900
      // 1 paid 1500 with no refund -> net cash 1500
      // Total net cash collected = 2400
      store.payments.set("pmt-1", {
        id: "pmt-1",
        invoiceId: "inv-p",
        status: PaymentStatus.PAID,
        amount: 1000,
      });
      store.paymentEvents.push({
        id: "evt-ref-1",
        paymentId: "pmt-1",
        status: PaymentStatus.REFUNDED,
        metadata: { refundAmount: 100 },
      });

      store.payments.set("pmt-2", {
        id: "pmt-2",
        invoiceId: "inv-paid",
        status: PaymentStatus.PAID,
        amount: 1500,
      });

      // Accrual Revenue: 5000
      store.revenues.push({ organizationId: "org-alpha", amount: 5000 });

      const report = await getCashVsAccrualReport("org-alpha");

      // Invoiced revenue = 1000 + 2000 + 1500 = 4500
      expect(report.invoicedRevenue).toBe(4500);
      // Net cash collected = (1000 - 100) + 1500 = 2400
      expect(report.cashCollected).toBe(2400);
      // Outstanding receivables = 1000 + 1000 = 2000
      expect(report.outstandingReceivables).toBe(2000);
      // Accrual revenue = 5000
      expect(report.accrualRevenue).toBe(5000);
      // Accrual vs Cash variance = 5000 - 2400 = 2600
      expect(report.accrualVsCashVariance).toBe(2600);
      // Invoiced vs Cash variance = 4500 - 2400 = 2100
      expect(report.invoicedVsCashVariance).toBe(2100);
    });

    it("GET /finance/reports/cash-vs-accrual returns report via REST endpoint", async () => {
      store.revenues.push({ organizationId: "org-alpha", amount: 1000 });

      const response = await request(app)
        .get("/finance/reports/cash-vs-accrual")
        .set("Authorization", `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.accrualRevenue).toBe(1000);
    });
  });

  describe("7. Upload Conflict Tracking & Isolation (F-04)", () => {
    it("tracks conflictsSkipped when uploaded expense rows conflict with existing data", async () => {
      // Existing expense in DB: amount 500 on 2026-01-01
      store.expenses.set("exp-orig", {
        id: "exp-orig",
        organizationId: "org-alpha",
        externalId: "org-alpha:ext:TX-CONFLICT-99",
        amount: 500,
        currency: "USD",
        date: new Date("2026-01-01"),
      });

      // Create CSV buffer with 2 rows:
      // Row 1: Valid new expense
      // Row 2: Conflicting expense with same externalId "TX-CONFLICT-99" but mismatched amount 999
      const csvData = [
        ["Date", "Amount", "Currency", "Type", "ExternalId", "Category"],
        ["2026-02-01", "250", "USD", "expense", "TX-NEW-1", "Travel"],
        ["2026-01-01", "999", "USD", "expense", "TX-CONFLICT-99", "Meals"], // Conflicting amount!
      ];

      const ws = XLSX.utils.aoa_to_sheet(csvData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
      const buffer = XLSX.write(wb, { type: "buffer", bookType: "csv" });

      const result = await processUploadedFile({
        buffer,
        mimeType: "text/csv",
        fileName: "expenses_conflict_test.csv",
        organizationId: "org-alpha",
        uploadedById: "usr-admin-1",
        fileUploadId: "fup-101",
      });

      expect(result.detectedType).toBe("analytics");
      expect(result.rowsIngested).toBe(1); // Only the valid row was ingested
      expect(result.conflictsSkipped).toBe(1); // Conflicting row was skipped and tracked
      expect(result.summary).toContain("Skipped 1 conflicting expense rows");
    });
  });

  describe("8. Multi-Tenant Isolation Enforcement", () => {
    it("never includes foreign organization expenses or invoices in financial reports", async () => {
      // Foreign organization records
      store.invoices.set("inv-beta", {
        id: "inv-beta",
        organizationId: "org-foreign-beta",
        status: "SENT",
        totalAmount: 100000,
        paidAmount: 0,
        balanceDue: 100000,
      });
      store.expenses.set("exp-beta", {
        id: "exp-beta",
        organizationId: "org-foreign-beta",
        amount: 80000,
      });
      store.revenues.push({
        organizationId: "org-foreign-beta",
        amount: 200000,
      });

      // Query reports for org-alpha
      const report = await getCashVsAccrualReport("org-alpha");
      expect(report.invoicedRevenue).toBe(0);
      expect(report.outstandingReceivables).toBe(0);
      expect(report.accrualRevenue).toBe(0);

      // Verify dashboard for org-alpha
      const response = await request(app)
        .get("/finance/expenses/dashboard")
        .set("Authorization", `Bearer ${authToken}`);

      expect(response.status).toBe(200);
      expect(response.body.totalExpenses).toBe(0);
      expect(response.body.outstandingInvoices).toBe(0);
    });
  });
});
