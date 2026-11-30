import express from "express";
import request from "supertest";

// Mock Prisma
const mockPrisma = {
  user: {
    findUnique: jest.fn(),
  },
  revenue: {
    findMany: jest.fn(),
    aggregate: jest.fn(),
  },
  expense: {
    findMany: jest.fn(),
  },
  financeExpense: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    aggregate: jest.fn(),
    groupBy: jest.fn(),
    count: jest.fn(),
  },
  invoice: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
  },
  lead: {
    findMany: jest.fn(),
  },
  deal: {
    findMany: jest.fn(),
  },
  attendance: {
    findMany: jest.fn(),
  },
  client: {
    findFirst: jest.fn(),
  },
  employee: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  payslip: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
  },
  activity: {
    create: jest.fn(),
  },
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

// Mock permission cache service so we can dynamically control granted permissions per user/org
const mockGetCachedPermissions = jest.fn();
jest.mock("../services/rbac/permissionCache.service", () => ({
  getCachedPermissions: (...args: any[]) => mockGetCachedPermissions(...args),
}));

// Mock PDF and Notification adapters to prevent filesystem writes during tests
jest.mock("../services/notification/adapters/financeNotification.adapter", () => ({
  FinanceNotificationAdapter: {
    notifyInvoiceCreated: jest.fn().mockResolvedValue({ success: true }),
    notifyInvoiceOverdue: jest.fn().mockResolvedValue({ success: true }),
  },
}));
jest.mock("../services/notification/adapters/hrNotification.adapter", () => ({
  HrNotificationAdapter: {
    notifyPayslipGenerated: jest.fn().mockResolvedValue({ success: true }),
  },
}));

import { reportingRouter } from "../routes/finance/reporting";
import { reportsRouter } from "../routes/reports";
import { invoiceRouter } from "../routes/finance/invoice";
import { expenseRouter } from "../routes/finance/expense";
import { payslipRouter } from "../routes/hr/payslip";
import { requireAuth, requireOrganization, signAccessToken } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";

// Build Express test application mirroring src/app.ts mounting
const app = express();
app.use(express.json());

// Routes mounted with requireAuth & requireOrganization exactly as in app.ts
app.use("/finance/reports", requireAuth, requireOrganization, reportingRouter);
app.use("/reports", requireAuth, requireOrganization, reportsRouter);
app.use("/finance/invoices", requireAuth, requireOrganization, invoiceRouter);
app.use("/finance/expenses", requireAuth, requireOrganization, expenseRouter);
app.use("/hr/payslips", requireAuth, requireOrganization, payslipRouter);

app.use(errorHandler);

// Test fixtures
const orgA = "org-alpha";
const orgB = "org-beta";
const userAId = "user-alpha-id";
const userBId = "user-beta-id";

// Tokens
const tokenOrgA = signAccessToken({ userId: userAId, role: "FINANCE_MANAGER", organizationId: orgA });
const tokenOrgB = signAccessToken({ userId: userBId, role: "FINANCE_MANAGER", organizationId: orgB });

const authA = { Authorization: `Bearer ${tokenOrgA}` };
const authB = { Authorization: `Bearer ${tokenOrgB}` };

describe("Phase 1: Backend Security Hotfix Verification", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Default mock user resolution
    mockPrisma.user.findUnique.mockImplementation(({ where }: { where: { id: string } }) => {
      if (where.id === userAId) {
        return Promise.resolve({ id: userAId, isActive: true, isSuspended: false, organizationId: orgA });
      }
      if (where.id === userBId) {
        return Promise.resolve({ id: userBId, isActive: true, isSuspended: false, organizationId: orgB });
      }
      return Promise.resolve(null);
    });

    // Default: give user full finance permissions
    mockGetCachedPermissions.mockResolvedValue([
      "finance.view",
      "reports.view",
      "reports.export",
      "invoices.view",
      "invoices.create",
      "invoices.update",
      "invoices.delete",
      "expenses.view",
      "expenses.create",
      "expenses.approve",
      "payslips.view",
      "payslips.create",
    ]);
  });

  // =========================================================================
  // SUITE 1: UNAUTHENTICATED REQUESTS REJECTION
  // =========================================================================
  describe("Suite 1: Unauthenticated Requests Rejection (401)", () => {
    it("rejects unauthenticated GET /finance/reports/pnl", async () => {
      await request(app).get("/finance/reports/pnl").expect(401);
    });

    it("rejects unauthenticated GET /finance/reports/revenue", async () => {
      await request(app).get("/finance/reports/revenue").expect(401);
    });

    it("rejects unauthenticated GET /finance/reports/expenses", async () => {
      await request(app).get("/finance/reports/expenses").expect(401);
    });

    it("rejects unauthenticated POST /reports/generate", async () => {
      await request(app)
        .post("/reports/generate")
        .send({ entity: "invoices", format: "csv" })
        .expect(401);
    });

    it("rejects unauthenticated GET /hr/payslips", async () => {
      await request(app).get("/hr/payslips").expect(401);
    });

    it("rejects unauthenticated POST /hr/payslips/generate", async () => {
      await request(app)
        .post("/hr/payslips/generate")
        .send({ employeeId: "emp-1", month: 11, year: 2026 })
        .expect(401);
    });

    it("rejects unauthenticated GET /finance/invoices/get-invoices", async () => {
      await request(app).get("/finance/invoices/get-invoices").expect(401);
    });

    it("rejects unauthenticated POST /finance/invoices/create", async () => {
      await request(app)
        .post("/finance/invoices/create")
        .send({ clientName: "Client A", dueDate: "2026-12-31", status: "DRAFT", items: [] })
        .expect(401);
    });

    it("rejects unauthenticated GET /finance/expenses/get-expenses", async () => {
      await request(app).get("/finance/expenses/get-expenses").expect(401);
    });

    it("rejects unauthenticated POST /finance/expenses/create", async () => {
      await request(app)
        .post("/finance/expenses/create")
        .send({ category: "OFFICE", amount: 100, expenseDate: "2026-11-23" })
        .expect(401);
    });
  });

  // =========================================================================
  // SUITE 2: RBAC PERMISSION ENFORCEMENT (403 FORBIDDEN)
  // =========================================================================
  describe("Suite 2: RBAC Permission Enforcement (403)", () => {
    it("blocks GET /finance/reports/pnl when user lacks reports.view permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["crm.view"]); // missing reports.view
      const res = await request(app).get("/finance/reports/pnl").set(authA).expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("reports.view");
    });

    it("blocks POST /reports/generate when user lacks reports.export permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["reports.view"]); // missing reports.export
      const res = await request(app)
        .post("/reports/generate")
        .set(authA)
        .send({ entity: "invoices", format: "csv" })
        .expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("reports.export");
    });

    it("blocks POST /finance/invoices/create when user lacks invoices.create permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["invoices.view"]); // missing invoices.create
      const res = await request(app)
        .post("/finance/invoices/create")
        .set(authA)
        .send({ clientName: "Acme Corp", dueDate: "2026-12-01", status: "DRAFT", items: [] })
        .expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("invoices.create");
    });

    it("blocks PATCH /finance/invoices/update-invoice/:id when user lacks invoices.update permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["invoices.view"]); // missing invoices.update
      const res = await request(app)
        .patch("/finance/invoices/update-invoice/inv-1")
        .set(authA)
        .send({ clientName: "Updated Name" })
        .expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("invoices.update");
    });

    it("blocks PATCH /finance/expenses/approve/:id when user lacks expenses.approve permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["expenses.view", "expenses.create"]); // missing expenses.approve
      const res = await request(app)
        .patch("/finance/expenses/approve/exp-1")
        .set(authA)
        .expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("expenses.approve");
    });

    it("blocks PATCH /finance/expenses/reimburse/:id when user lacks expenses.approve permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["expenses.view", "expenses.create"]); // missing expenses.approve
      const res = await request(app)
        .patch("/finance/expenses/reimburse/exp-1")
        .set(authA)
        .expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("expenses.approve");
    });

    it("blocks POST /hr/payslips/generate when user lacks payslips.create permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["payslips.view"]); // missing payslips.create
      const res = await request(app)
        .post("/hr/payslips/generate")
        .set(authA)
        .send({ employeeId: "emp-1", month: 11, year: 2026 })
        .expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("payslips.create");
    });

    it("blocks GET /hr/payslips when user lacks payslips.view permission", async () => {
      mockGetCachedPermissions.mockResolvedValue(["employees.view"]); // missing payslips.view
      const res = await request(app).get("/hr/payslips").set(authA).expect(403);
      expect(res.body.success).toBe(false);
      expect(res.body.requiredPermission).toBe("payslips.view");
    });
  });

  // =========================================================================
  // SUITE 3: MULTI-TENANT ISOLATION (CROSS-TENANT PROTECTION)
  // =========================================================================
  describe("Suite 3: Multi-Tenant Data Isolation (Org A vs Org B)", () => {
    it("ensures GET /finance/reports/pnl scopes database queries strictly to the caller's organizationId", async () => {
      mockPrisma.revenue.findMany.mockResolvedValue([{ amount: 50000 }]);
      mockPrisma.expense.findMany.mockResolvedValue([{ amount: 20000 }]);

      const res = await request(app).get("/finance/reports/pnl").set(authA).expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.totalRevenue).toBe(50000);
      expect(res.body.data.totalExpenses).toBe(20000);
      expect(res.body.data.profit).toBe(30000);

      // Verify that database calls explicitly scoped to orgA
      expect(mockPrisma.revenue.findMany).toHaveBeenCalledWith({ where: { organizationId: orgA } });
      expect(mockPrisma.expense.findMany).toHaveBeenCalledWith({ where: { organizationId: orgA } });
    });

    it("ensures POST /reports/generate scopes entity queries strictly to caller's organizationId", async () => {
      mockPrisma.invoice.findMany.mockResolvedValue([
        { id: "inv-1", clientName: "Client A", status: "SENT", dueDate: new Date(), createdAt: new Date() },
      ]);

      await request(app)
        .post("/reports/generate")
        .set(authA)
        .send({ entity: "invoices", format: "csv" })
        .expect(200);

      expect(mockPrisma.invoice.findMany).toHaveBeenCalledWith({ where: { organizationId: orgA } });
    });

    it("ensures GET /hr/payslips strictly filters by employee organizationId", async () => {
      mockPrisma.payslip.findMany.mockResolvedValue([]);

      await request(app).get("/hr/payslips").set(authA).expect(200);

      expect(mockPrisma.payslip.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { employee: { organizationId: orgA } },
        })
      );
    });

    it("prevents User A from viewing Payslip belonging to Org B (returns 404)", async () => {
      // Return null when queried with Org A's ID
      mockPrisma.payslip.findFirst.mockResolvedValue(null);

      const res = await request(app).get("/hr/payslips/ps-orgB-123").set(authA).expect(404);
      expect(res.body.success).toBe(false);

      expect(mockPrisma.payslip.findFirst).toHaveBeenCalledWith({
        where: {
          id: "ps-orgB-123",
          employee: { organizationId: orgA },
        },
        include: {
          employee: {
            include: { user: true },
          },
        },
      });
    });

    it("prevents User A from updating an Expense belonging to Org B (returns 404)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue(null); // not found in orgA

      await request(app)
        .patch("/finance/expenses/update-expense/exp-orgB-456")
        .set(authA)
        .send({ amount: 9999 })
        .expect(404);

      expect(mockPrisma.financeExpense.findFirst).toHaveBeenCalledWith({
        where: { id: "exp-orgB-456", organizationId: orgA },
      });
      expect(mockPrisma.financeExpense.update).not.toHaveBeenCalled();
    });

    it("prevents User A from approving an Expense belonging to Org B (returns 404)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue(null); // not found in orgA

      await request(app)
        .patch("/finance/expenses/approve/exp-orgB-456")
        .set(authA)
        .expect(404);

      expect(mockPrisma.financeExpense.findFirst).toHaveBeenCalledWith({
        where: { id: "exp-orgB-456", organizationId: orgA },
      });
      expect(mockPrisma.financeExpense.update).not.toHaveBeenCalled();
    });

    it("prevents User A from reimbursing an Expense belonging to Org B (returns 404)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue(null); // not found in orgA

      await request(app)
        .patch("/finance/expenses/reimburse/exp-orgB-456")
        .set(authA)
        .expect(404);

      expect(mockPrisma.financeExpense.findFirst).toHaveBeenCalledWith({
        where: { id: "exp-orgB-456", organizationId: orgA },
      });
      expect(mockPrisma.financeExpense.update).not.toHaveBeenCalled();
    });

    it("prevents User A from deleting an Expense belonging to Org B (returns 404)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue(null); // not found in orgA

      await request(app)
        .delete("/finance/expenses/delete-expense/exp-orgB-456")
        .set(authA)
        .expect(404);

      expect(mockPrisma.financeExpense.findFirst).toHaveBeenCalledWith({
        where: { id: "exp-orgB-456", organizationId: orgA },
      });
      expect(mockPrisma.financeExpense.delete).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // SUITE 4: STATUS LIFECYCLE & INTEGRITY CHECKS
  // =========================================================================
  describe("Suite 4: Financial Status Lifecycle & Integrity", () => {
    it("rejects modifying an expense that is already APPROVED (returns 400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-approved-1",
        organizationId: orgA,
        status: "APPROVED",
        amount: 500,
      });

      const res = await request(app)
        .patch("/finance/expenses/update-expense/exp-approved-1")
        .set(authA)
        .send({ amount: 999 })
        .expect(400);

      expect(res.body.message).toContain("Cannot modify an expense that has already been approved or reimbursed");
      expect(mockPrisma.financeExpense.update).not.toHaveBeenCalled();
    });

    it("rejects modifying an expense that is already REIMBURSED (returns 400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-reimbursed-1",
        organizationId: orgA,
        status: "REIMBURSED",
        amount: 500,
      });

      const res = await request(app)
        .patch("/finance/expenses/update-expense/exp-reimbursed-1")
        .set(authA)
        .send({ amount: 999 })
        .expect(400);

      expect(res.body.message).toContain("Cannot modify an expense that has already been approved or reimbursed");
      expect(mockPrisma.financeExpense.update).not.toHaveBeenCalled();
    });

    it("rejects deleting an expense that is APPROVED (returns 400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-approved-1",
        organizationId: orgA,
        status: "APPROVED",
      });

      const res = await request(app)
        .delete("/finance/expenses/delete-expense/exp-approved-1")
        .set(authA)
        .expect(400);

      expect(res.body.message).toContain("Cannot delete an approved or reimbursed expense");
      expect(mockPrisma.financeExpense.delete).not.toHaveBeenCalled();
    });

    it("allows authorized approval of a PENDING expense", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-pending-1",
        organizationId: orgA,
        status: "PENDING",
      });
      mockPrisma.financeExpense.update.mockResolvedValue({
        id: "exp-pending-1",
        organizationId: orgA,
        status: "APPROVED",
      });

      const res = await request(app)
        .patch("/finance/expenses/approve/exp-pending-1")
        .set(authA)
        .expect(200);

      expect(res.body.status).toBe("APPROVED");
      expect(mockPrisma.financeExpense.update).toHaveBeenCalledWith({
        where: { id: "exp-pending-1" },
        data: { status: "APPROVED" },
      });
    });

    it("allows authorized reimbursement of an expense", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-approved-1",
        organizationId: orgA,
        status: "APPROVED",
      });
      mockPrisma.financeExpense.update.mockResolvedValue({
        id: "exp-approved-1",
        organizationId: orgA,
        status: "REIMBURSED",
      });

      const res = await request(app)
        .patch("/finance/expenses/reimburse/exp-approved-1")
        .set(authA)
        .expect(200);

      expect(res.body.status).toBe("REIMBURSED");
      expect(mockPrisma.financeExpense.update).toHaveBeenCalledWith({
        where: { id: "exp-approved-1" },
        data: { status: "REIMBURSED" },
      });
    });
  });
});
