import express from "express";
import request from "supertest";
import { InvoiceStatus, PaymentMethod, PaymentStatus, Prisma } from "@prisma/client";

// In-memory mock database for isolated testing
const mockPrisma: any = {
  $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
  user: {
    findUnique: jest.fn(),
  },
  client: {
    findFirst: jest.fn(),
  },
  invoice: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
  },
  payment: {
    create: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  paymentEvent: {
    create: jest.fn(),
    findMany: jest.fn(),
  },
  auditLog: {
    create: jest.fn(),
    findMany: jest.fn(),
  },
  activity: {
    create: jest.fn(),
  },
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

const mockGetCachedPermissions = jest.fn();
jest.mock("../services/rbac/permissionCache.service", () => ({
  getCachedPermissions: (...args: any[]) => mockGetCachedPermissions(...args),
}));

import { invoiceRouter } from "../routes/finance/invoice";
import { requireAuth, requireOrganization, signAccessToken } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";
import {
  validateInvoiceStatusTransition,
  recordInvoiceAudit,
  getInvoiceAuditHistory,
} from "../services/finance/invoiceAudit.service";
import { AppError } from "../shared/error";

const app = express();
app.use(express.json());
app.use("/finance/invoices", requireAuth, requireOrganization, invoiceRouter);
app.use(errorHandler);

const ORG_A = "org-corp-a";
const USER_A = "user-finance-a";
const tokenA = signAccessToken({ userId: USER_A, role: "CFO", organizationId: ORG_A });
const authA = { Authorization: `Bearer ${tokenA}` };

const ORG_B = "org-corp-b";
const USER_B = "user-finance-b";
const tokenB = signAccessToken({ userId: USER_B, role: "CFO", organizationId: ORG_B });
const authB = { Authorization: `Bearer ${tokenB}` };

describe("Stage 6 Phase 6B: Invoice Audit Trail & Status Mutation Protection", () => {
  let storedAuditLogs: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedAuditLogs = [];

    mockPrisma.$transaction.mockImplementation(async (cb: any) => cb(mockPrisma));

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === USER_A) {
        return { id: USER_A, isActive: true, isSuspended: false, organizationId: ORG_A };
      }
      if (where.id === USER_B) {
        return { id: USER_B, isActive: true, isSuspended: false, organizationId: ORG_B };
      }
      return null;
    });

    mockGetCachedPermissions.mockResolvedValue([
      "invoices.view",
      "invoices.create",
      "invoices.update",
      "invoices.delete",
    ]);

    mockPrisma.auditLog.create.mockImplementation(async ({ data }: any) => {
      const entry = {
        id: `audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ...data,
        createdAt: new Date(),
      };
      storedAuditLogs.push(entry);
      return entry;
    });

    mockPrisma.auditLog.findMany.mockImplementation(async ({ where }: any) => {
      let filtered = [...storedAuditLogs];
      if (where?.organizationId) {
        filtered = filtered.filter((l) => l.organizationId === where.organizationId);
      }
      if (where?.action?.in) {
        filtered = filtered.filter((l) => where.action.in.includes(l.action));
      }
      return filtered;
    });
  });

  describe("1. Invoice Creation Audit Trail", () => {
    it("POST /finance/invoices/create emits immutable INVOICE_CREATED audit log with financial metadata", async () => {
      const mockCreated = {
        id: "inv-new-101",
        organizationId: ORG_A,
        clientName: "Acme Industries",
        dueDate: new Date("2026-12-31"),
        status: "DRAFT",
        subtotal: new Prisma.Decimal("1000.00"),
        totalAmount: new Prisma.Decimal("1000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        items: [{ id: "item-1", description: "Consulting", quantity: 10, price: 100, total: 1000 }],
      };

      mockPrisma.invoice.create.mockResolvedValue(mockCreated);

      const res = await request(app)
        .post("/finance/invoices/create")
        .set(authA)
        .send({
          clientName: "Acme Industries",
          dueDate: "2026-12-31",
          status: "DRAFT",
          items: [{ description: "Consulting", quantity: 10, price: 100 }],
        })
        .expect(201);

      expect(res.body.id).toBe("inv-new-101");

      // Verify AuditLog creation
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: ORG_A,
            userId: USER_A,
            action: "INVOICE_CREATED",
            metadata: expect.objectContaining({
              invoiceId: "inv-new-101",
              clientName: "Acme Industries",
              status: "DRAFT",
              itemCount: 1,
            }),
          }),
        })
      );
    });

    it("POST /finance/invoices/create with PAID status without settlement evidence is rejected (400 Bad Request)", async () => {
      const res = await request(app)
        .post("/finance/invoices/create")
        .set(authA)
        .send({
          clientName: "Ghost Attempt Corp",
          dueDate: "2026-12-31",
          status: "PAID",
          items: [{ description: "Design", quantity: 5, price: 1000 }],
        })
        .expect(400);

      expect(res.body.message).toContain("Direct creation of an invoice with status PAID without documented settlement evidence is prohibited");
      expect(res.body.message).toContain("POST /finance/invoices/:id/record-payment");
      expect(mockPrisma.payment.create).not.toHaveBeenCalled();
      expect(mockPrisma.invoice.create).not.toHaveBeenCalled();
    });

    it("POST /finance/invoices/create with PAID status and documented settlement evidence creates a genuine Payment record and emits INVOICE_PAYMENT_RECORDED", async () => {
      const mockCreated = {
        id: "inv-paid-init",
        organizationId: ORG_A,
        clientName: "Zenith Corp",
        dueDate: new Date("2026-12-31"),
        status: "PAID",
        subtotal: new Prisma.Decimal("5000.00"),
        totalAmount: new Prisma.Decimal("5000.00"),
        paidAmount: new Prisma.Decimal("5000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        items: [{ id: "item-1", description: "Design", quantity: 5, price: 1000, total: 5000 }],
      };

      mockPrisma.invoice.create.mockResolvedValue(mockCreated);
      mockPrisma.payment.create.mockResolvedValue({ id: "pay-init-1", amount: 5000, status: PaymentStatus.PAID });

      const res = await request(app)
        .post("/finance/invoices/create")
        .set(authA)
        .send({
          clientName: "Zenith Corp",
          dueDate: "2026-12-31",
          status: "PAID",
          items: [{ description: "Design", quantity: 5, price: 1000 }],
          settlement: {
            method: "BANK_TRANSFER",
            reference: "UTR9876543210",
            notes: "Direct wire settlement on sign-off",
          },
        })
        .expect(201);

      expect(res.body.status).toBe("PAID");

      // Verify documented settlement payment record was created in the database
      expect(mockPrisma.payment.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            invoiceId: "inv-paid-init",
            amount: 5000,
            status: PaymentStatus.PAID,
          }),
        })
      );

      // Verify both INVOICE_CREATED and INVOICE_PAYMENT_RECORDED were logged
      const createdCall = mockPrisma.auditLog.create.mock.calls.find(
        (c: any) => c[0].data.action === "INVOICE_CREATED"
      );
      const paymentCall = mockPrisma.auditLog.create.mock.calls.find(
        (c: any) => c[0].data.action === "INVOICE_PAYMENT_RECORDED"
      );

      expect(createdCall).toBeDefined();
      expect(paymentCall).toBeDefined();
      expect(paymentCall[0].data.metadata).toMatchObject({
        paymentId: "pay-init-1",
        method: "BANK_TRANSFER",
        reference: "UTR9876543210",
        amountPaidAfter: 5000,
        balanceDueAfter: 0,
        invoiceStatus: "PAID",
      });
    });
  });

  describe("2. Invoice Update Audit Trail", () => {
    it("PATCH /finance/invoices/update-invoice/:id records INVOICE_UPDATED audit log with field-level diff", async () => {
      const existing = {
        id: "inv-upd-1",
        organizationId: ORG_A,
        clientName: "Old Name",
        dueDate: new Date("2026-12-15"),
        status: "DRAFT",
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        payments: [],
      };

      const updated = {
        ...existing,
        clientName: "New Client Name",
        items: [],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(existing);
      mockPrisma.invoice.update.mockResolvedValue(updated);

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${existing.id}`)
        .set(authA)
        .send({ clientName: "New Client Name" })
        .expect(200);

      expect(res.body.clientName).toBe("New Client Name");

      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: ORG_A,
            userId: USER_A,
            action: "INVOICE_UPDATED",
            metadata: expect.objectContaining({
              invoiceId: existing.id,
              changes: expect.objectContaining({
                clientName: { from: "Old Name", to: "New Client Name" },
              }),
            }),
          }),
        })
      );
    });

    it("PATCH /finance/invoices/update-invoice/:id records INVOICE_STATUS_CHANGED when status transitions", async () => {
      const existing = {
        id: "inv-stat-1",
        organizationId: ORG_A,
        clientName: "Client A",
        dueDate: new Date("2026-12-15"),
        status: "DRAFT",
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        payments: [],
      };

      const updated = {
        ...existing,
        status: "SENT",
        items: [],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(existing);
      mockPrisma.invoice.update.mockResolvedValue(updated);

      await request(app)
        .patch(`/finance/invoices/update-invoice/${existing.id}`)
        .set(authA)
        .send({ status: "SENT" })
        .expect(200);

      // Verify INVOICE_STATUS_CHANGED audit entry
      const statusLogCall = mockPrisma.auditLog.create.mock.calls.find(
        (c: any) => c[0].data.action === "INVOICE_STATUS_CHANGED"
      );
      expect(statusLogCall).toBeDefined();
      expect(statusLogCall[0].data.metadata).toMatchObject({
        invoiceId: existing.id,
        fromStatus: "DRAFT",
        toStatus: "SENT",
      });
    });
  });

  describe("3. Status Mutation Protection (Financial Integrity)", () => {
    it("blocks reverting a paid invoice to DRAFT (400 Bad Request)", async () => {
      const paidInvoice = {
        id: "inv-paid-revert",
        organizationId: ORG_A,
        clientName: "Paid Client",
        status: "PAID",
        totalAmount: new Prisma.Decimal("2000.00"),
        paidAmount: new Prisma.Decimal("2000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        payments: [{ id: "pay-1", status: "PAID", amount: 2000 }],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(paidInvoice);

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${paidInvoice.id}`)
        .set(authA)
        .send({ status: "DRAFT" })
        .expect(400);

      expect(res.body.message).toContain("Cannot revert a paid or partially paid invoice to DRAFT");
      expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
    });

    it("blocks reverting a partially paid invoice to DRAFT (400 Bad Request)", async () => {
      const partialInvoice = {
        id: "inv-part-revert",
        organizationId: ORG_A,
        clientName: "Partial Client",
        status: "PARTIALLY_PAID",
        totalAmount: new Prisma.Decimal("5000.00"),
        paidAmount: new Prisma.Decimal("2000.00"),
        balanceDue: new Prisma.Decimal("3000.00"),
        payments: [{ id: "pay-1", status: "PAID", amount: 2000 }],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(partialInvoice);

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${partialInvoice.id}`)
        .set(authA)
        .send({ status: "DRAFT" })
        .expect(400);

      expect(res.body.message).toContain("Cannot revert a paid or partially paid invoice to DRAFT");
      expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
    });

    it("blocks marking a fully paid invoice as OVERDUE (400 Bad Request)", async () => {
      const fullyPaidInvoice = {
        id: "inv-fully-paid-overdue",
        organizationId: ORG_A,
        clientName: "Fully Paid Client",
        status: "PAID",
        totalAmount: new Prisma.Decimal("3000.00"),
        paidAmount: new Prisma.Decimal("3000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        payments: [{ id: "pay-1", status: "PAID", amount: 3000 }],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(fullyPaidInvoice);

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${fullyPaidInvoice.id}`)
        .set(authA)
        .send({ status: "OVERDUE" })
        .expect(400);

      expect(res.body.message).toContain("Fully paid invoice cannot be marked OVERDUE");
      expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
    });

    it("blocks reverting a fully paid invoice to SENT (400 Bad Request)", async () => {
      const fullyPaidInvoice = {
        id: "inv-fully-paid-sent",
        organizationId: ORG_A,
        clientName: "Fully Paid Client",
        status: "PAID",
        totalAmount: new Prisma.Decimal("3000.00"),
        paidAmount: new Prisma.Decimal("3000.00"),
        balanceDue: new Prisma.Decimal("0.00"),
        payments: [{ id: "pay-1", status: "PAID", amount: 3000 }],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(fullyPaidInvoice);

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${fullyPaidInvoice.id}`)
        .set(authA)
        .send({ status: "SENT" })
        .expect(400);

      expect(res.body.message).toContain("Fully paid invoice cannot be reverted to SENT");
      expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
    });

    it("blocks manually setting status to PAID when balance is outstanding without settlement (400)", async () => {
      const unpaidInvoice = {
        id: "inv-unpaid-jump",
        organizationId: ORG_A,
        clientName: "Unpaid Client",
        status: "SENT",
        totalAmount: new Prisma.Decimal("4000.00"),
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("4000.00"),
        payments: [],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(unpaidInvoice);

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${unpaidInvoice.id}`)
        .set(authA)
        .send({ status: "PAID" })
        .expect(400);

      expect(res.body.message).toContain("Cannot mark invoice as PAID while balance is outstanding");
      expect(mockPrisma.invoice.update).not.toHaveBeenCalled();
    });
  });

  describe("4. Transactional Consistency & Rollback Guarantees", () => {
    it("rolls back invoice update when audit logging or transaction fails", async () => {
      const existing = {
        id: "inv-tx-fail",
        organizationId: ORG_A,
        clientName: "Tx Client",
        dueDate: new Date("2026-12-15"),
        status: "DRAFT",
        paidAmount: new Prisma.Decimal("0.00"),
        balanceDue: new Prisma.Decimal("1000.00"),
        payments: [],
      };

      mockPrisma.invoice.findFirst.mockResolvedValue(existing);

      // Simulate transactional failure during update or audit logging
      mockPrisma.$transaction.mockImplementation(async (cb: any) => {
        throw new Error("Simulated database transaction rollback");
      });

      const res = await request(app)
        .patch(`/finance/invoices/update-invoice/${existing.id}`)
        .set(authA)
        .send({ clientName: "Will Rollback" })
        .expect(500);

      // Verify no orphaned audit log exists in store
      expect(storedAuditLogs.length).toBe(0);
    });

    it("scrubs sensitive fields from audit metadata before persisting", async () => {
      const scrubbedLog = await recordInvoiceAudit({
        organizationId: ORG_A,
        actorId: USER_A,
        invoiceId: "inv-scrub-1",
        action: "INVOICE_UPDATED",
        metadata: {
          clientName: "Secure Client",
          secretKey: "super_secret_token_123",
          creditCard: "4111222233334444",
          nested: {
            apiKey: "hidden_api_key",
            safeField: "safeValue",
          },
        },
      });

      expect(scrubbedLog.metadata.secretKey).toBe("[REDACTED]");
      expect(scrubbedLog.metadata.creditCard).toBe("[REDACTED]");
      expect(scrubbedLog.metadata.nested.apiKey).toBe("[REDACTED]");
      expect(scrubbedLog.metadata.nested.safeField).toBe("safeValue");
      expect(scrubbedLog.metadata.clientName).toBe("Secure Client");
    });
  });

  describe("5. Retrieval of Invoice Audit History & Tenant Isolation", () => {
    it("GET /finance/invoices/:id/history returns immutable audit records for the invoice", async () => {
      const invoiceId = "inv-hist-1";

      mockPrisma.invoice.findFirst.mockResolvedValue({
        id: invoiceId,
        organizationId: ORG_A,
      });

      storedAuditLogs = [
        {
          id: "audit-1",
          organizationId: ORG_A,
          userId: USER_A,
          action: "INVOICE_CREATED",
          createdAt: new Date("2026-11-01"),
          metadata: { invoiceId, clientName: "Client A", status: "DRAFT" },
        },
        {
          id: "audit-2",
          organizationId: ORG_A,
          userId: USER_A,
          action: "INVOICE_UPDATED",
          createdAt: new Date("2026-11-02"),
          metadata: { invoiceId, changes: { status: { from: "DRAFT", to: "SENT" } } },
        },
        {
          id: "audit-other",
          organizationId: ORG_A,
          userId: USER_A,
          action: "INVOICE_UPDATED",
          createdAt: new Date("2026-11-03"),
          metadata: { invoiceId: "other-invoice-99" }, // Belongs to different invoice
        },
      ];

      const res = await request(app)
        .get(`/finance/invoices/${invoiceId}/history`)
        .set(authA)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(2);
      expect(res.body.data.map((d: any) => d.id)).toEqual(["audit-1", "audit-2"]);
    });

    it("GET /finance/invoices/history/:id (alias endpoint) returns identical audit history", async () => {
      const invoiceId = "inv-hist-alias";

      mockPrisma.invoice.findFirst.mockResolvedValue({
        id: invoiceId,
        organizationId: ORG_A,
      });

      storedAuditLogs = [
        {
          id: "audit-alias-1",
          organizationId: ORG_A,
          userId: USER_A,
          action: "INVOICE_CREATED",
          createdAt: new Date(),
          metadata: { invoiceId },
        },
      ];

      const res = await request(app)
        .get(`/finance/invoices/history/${invoiceId}`)
        .set(authA)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(1);
      expect(res.body.data[0].id).toBe("audit-alias-1");
    });

    it("enforces tenant boundary: Org B cannot access Org A invoice audit history (404 Not Found)", async () => {
      const invoiceId = "inv-org-a-private";

      // When queried with Org B's organizationId, invoice is not found
      mockPrisma.invoice.findFirst.mockImplementation(async ({ where }: any) => {
        if (where.id === invoiceId && where.organizationId === ORG_A) {
          return { id: invoiceId, organizationId: ORG_A };
        }
        return null;
      });

      const res = await request(app)
        .get(`/finance/invoices/${invoiceId}/history`)
        .set(authB) // Org B user
        .expect(404);

      expect(res.body.message).toContain("Invoice not found");
    });

    it("enforces RBAC permissions: user lacking invoices.view permission is rejected with 403 Forbidden", async () => {
      mockGetCachedPermissions.mockResolvedValue(["expenses.view"]); // missing invoices.view

      const res = await request(app)
        .get("/finance/invoices/inv-101/history")
        .set(authA)
        .expect(403);

      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("invoices.view");
    });
  });

  describe("6. Unit Validation Tests for validateInvoiceStatusTransition", () => {
    it("allows valid lifecycle transitions (DRAFT -> SENT, SENT -> OVERDUE)", () => {
      expect(() => {
        validateInvoiceStatusTransition(
          { status: "DRAFT", paidAmount: 0, balanceDue: 1000 },
          "SENT"
        );
      }).not.toThrow();

      expect(() => {
        validateInvoiceStatusTransition(
          { status: "SENT", paidAmount: 0, balanceDue: 1000 },
          "OVERDUE"
        );
      }).not.toThrow();
    });

    it("is a no-op when target status is unchanged or undefined", () => {
      expect(() => {
        validateInvoiceStatusTransition({ status: "PAID", paidAmount: 500 }, "PAID");
      }).not.toThrow();

      expect(() => {
        validateInvoiceStatusTransition({ status: "PAID", paidAmount: 500 }, undefined);
      }).not.toThrow();
    });

    it("throws AppError on forbidden transitions", () => {
      expect(() => {
        validateInvoiceStatusTransition(
          { status: "PAID", paidAmount: 1000, balanceDue: 0 },
          "DRAFT"
        );
      }).toThrow(AppError);

      expect(() => {
        validateInvoiceStatusTransition(
          { status: "PAID", paidAmount: 1000, balanceDue: 0 },
          "OVERDUE"
        );
      }).toThrow(AppError);

      expect(() => {
        validateInvoiceStatusTransition(
          { status: "SENT", paidAmount: 0, balanceDue: 1000 },
          "PAID"
        );
      }).toThrow(AppError);
    });
  });
});
