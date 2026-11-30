import express from "express";
import request from "supertest";

const mockPrisma: any = {
  user: {
    findUnique: jest.fn(),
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
  revenue: {
    aggregate: jest.fn(),
  },
  invoice: {
    count: jest.fn(),
  },
  auditLog: {
    create: jest.fn(),
    findMany: jest.fn(),
  },
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

const mockGetCachedPermissions = jest.fn();
jest.mock("../services/rbac/permissionCache.service", () => ({
  getCachedPermissions: (...args: any[]) => mockGetCachedPermissions(...args),
}));

import { expenseRouter } from "../routes/finance/expense";
import { requireAuth, requireOrganization, signAccessToken } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";

const app = express();
app.use(express.json());
app.use("/finance/expenses", requireAuth, requireOrganization, expenseRouter);
app.use(errorHandler);

const ORG_A = "org-alpha-99";
const USER_A = "user-finance-a";

const tokenA = signAccessToken({ userId: USER_A, role: "CFO", organizationId: ORG_A });
const authA = { Authorization: `Bearer ${tokenA}` };

describe("Stage 5: Finance Expense Routes (Workflow, Rejection, Reimbursement & Reversal)", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockResolvedValue({
      id: USER_A,
      isActive: true,
      isSuspended: false,
      organizationId: ORG_A,
    });

    // Grant full finance permissions
    mockGetCachedPermissions.mockResolvedValue([
      "expenses.view",
      "expenses.create",
      "expenses.approve",
      "reports.export",
    ]);

    mockPrisma.financeExpense.findMany.mockResolvedValue([]);
    mockPrisma.auditLog.create.mockResolvedValue({ id: "audit-1" });
    mockPrisma.auditLog.findMany.mockResolvedValue([]);
  });

  describe("1. POST /finance/expenses/create", () => {
    it("creates a pending expense claim and returns 201", async () => {
      const createdExpense = {
        id: "exp-test-1",
        organizationId: ORG_A,
        submittedById: USER_A,
        category: "TRAVEL",
        amount: 350.5,
        description: "Travel to client HQ",
        status: "PENDING",
        expenseDate: new Date("2026-11-20"),
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      mockPrisma.financeExpense.create.mockResolvedValue(createdExpense);

      const res = await request(app)
        .post("/finance/expenses/create")
        .set(authA)
        .send({
          category: "TRAVEL",
          amount: 350.5,
          description: "Travel to client HQ",
          expenseDate: "2026-11-20",
        })
        .expect(201);

      expect(res.body.id).toBe("exp-test-1");
      expect(res.body.status).toBe("PENDING");
      expect(mockPrisma.financeExpense.create).toHaveBeenCalled();
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "EXPENSE_CREATED",
            userId: USER_A,
            organizationId: ORG_A,
          }),
        })
      );
    });

    it("rejects non-positive amounts with 400", async () => {
      await request(app)
        .post("/finance/expenses/create")
        .set(authA)
        .send({
          category: "TRAVEL",
          amount: -50,
          expenseDate: "2026-11-20",
        })
        .expect(400);
    });
  });

  describe("2. PATCH /finance/expenses/approve/:id", () => {
    it("approves a pending claim (200)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-pending-1",
        organizationId: ORG_A,
        status: "PENDING",
        amount: 500,
        category: "OFFICE",
      });
      mockPrisma.financeExpense.update.mockResolvedValue({
        id: "exp-pending-1",
        organizationId: ORG_A,
        status: "APPROVED",
        amount: 500,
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
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "EXPENSE_APPROVED",
          }),
        })
      );
    });

    it("rejects approving an already reimbursed claim with 400", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-reimbursed-1",
        organizationId: ORG_A,
        status: "REIMBURSED",
      });

      const res = await request(app)
        .patch("/finance/expenses/approve/exp-reimbursed-1")
        .set(authA)
        .expect(400);

      expect(res.body.message).toContain("Cannot approve an expense that has already been reimbursed");
    });
  });

  describe("3. PATCH /finance/expenses/reject/:id", () => {
    it("rejects a claim, logs EXPENSE_REJECTED in AuditLog, and returns 200", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-rej-1",
        organizationId: ORG_A,
        status: "PENDING",
        submittedById: "user-sub-1",
        amount: 600,
        category: "OTHER",
      });

      const res = await request(app)
        .patch("/finance/expenses/reject/exp-rej-1")
        .set(authA)
        .send({ reason: "Unapproved entertainment expense" })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.auditLogged).toBe(true);
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "EXPENSE_REJECTED",
            metadata: expect.objectContaining({
              reason: "Unapproved entertainment expense",
              expenseId: "exp-rej-1",
            }),
          }),
        })
      );
    });

    it("rejects rejecting an already reimbursed claim with 400", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-rej-2",
        organizationId: ORG_A,
        status: "REIMBURSED",
      });

      const res = await request(app)
        .patch("/finance/expenses/reject/exp-rej-2")
        .set(authA)
        .send({ reason: "Late rejection attempt" })
        .expect(400);

      expect(res.body.message).toContain("Cannot reject an expense that has already been reimbursed");
    });
  });

  describe("4. PATCH /finance/expenses/reimburse/:id", () => {
    it("reimburses an approved claim with disbursement details and returns 200", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-app-1",
        organizationId: ORG_A,
        status: "APPROVED",
        amount: 1200,
      });
      mockPrisma.financeExpense.update.mockResolvedValue({
        id: "exp-app-1",
        organizationId: ORG_A,
        status: "REIMBURSED",
        amount: 1200,
      });

      const res = await request(app)
        .patch("/finance/expenses/reimburse/exp-app-1")
        .set(authA)
        .send({
          method: "BANK_TRANSFER",
          reference: "RTGS-20261130-101",
          notes: "Processed via payout runner",
        })
        .expect(200);

      expect(res.body.status).toBe("REIMBURSED");
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "EXPENSE_REIMBURSED",
            metadata: expect.objectContaining({
              method: "BANK_TRANSFER",
              reference: "RTGS-20261130-101",
            }),
          }),
        })
      );
    });

    it("enforces that unapproved PENDING claims cannot be reimbursed (400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-pen-1",
        organizationId: ORG_A,
        status: "PENDING",
      });

      const res = await request(app)
        .patch("/finance/expenses/reimburse/exp-pen-1")
        .set(authA)
        .send({ method: "CASH" })
        .expect(400);

      expect(res.body.message).toContain("Expense must be approved before reimbursement");
    });
  });

  describe("5. POST /finance/expenses/reverse/:id", () => {
    it("records a reversal for an approved or reimbursed claim (200)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-rev-1",
        organizationId: ORG_A,
        status: "REIMBURSED",
        amount: 800,
        category: "TRAVEL",
      });

      const res = await request(app)
        .post("/finance/expenses/reverse/exp-rev-1")
        .set(authA)
        .send({ reason: "Duplicate reimbursement detected by audit" })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.reversalAuditLogged).toBe(true);
      expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: "EXPENSE_REVERSED",
            metadata: expect.objectContaining({
              reason: "Duplicate reimbursement detected by audit",
              originalStatus: "REIMBURSED",
              originalAmount: 800,
            }),
          }),
        })
      );
    });

    it("rejects reversing a PENDING claim that was never approved or reimbursed (400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-rev-pending",
        organizationId: ORG_A,
        status: "PENDING",
      });

      const res = await request(app)
        .post("/finance/expenses/reverse/exp-rev-pending")
        .set(authA)
        .send({ reason: "Cannot reverse pending" })
        .expect(400);

      expect(res.body.message).toContain("Cannot reverse a pending expense claim that has not been approved or reimbursed");
    });
  });

  describe("6. GET /finance/expenses/history/:id", () => {
    it("returns the audit history for an expense", async () => {
      mockPrisma.auditLog.findMany.mockResolvedValue([
        {
          id: "log-1",
          organizationId: ORG_A,
          action: "EXPENSE_CREATED",
          metadata: { expenseId: "exp-hist-1", amount: 100 },
          createdAt: new Date(),
        },
      ]);

      const res = await request(app)
        .get("/finance/expenses/history/exp-hist-1")
        .set(authA)
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].action).toBe("EXPENSE_CREATED");
    });
  });

  describe("7. GET /finance/expenses/dashboard Status Awareness", () => {
    it("sums only APPROVED and REIMBURSED expenses in totalExpenses", async () => {
      mockPrisma.revenue.aggregate.mockResolvedValue({ _sum: { amount: 100000 } });
      mockPrisma.financeExpense.aggregate.mockResolvedValue({ _sum: { amount: 45000 } });
      mockPrisma.financeExpense.count
        .mockResolvedValueOnce(3) // pending
        .mockResolvedValueOnce(5) // approved
        .mockResolvedValueOnce(2); // reimbursed
      mockPrisma.invoice.count.mockResolvedValue(4);

      const res = await request(app)
        .get("/finance/expenses/dashboard")
        .set(authA)
        .expect(200);

      expect(res.body.totalRevenue).toBe(100000);
      expect(res.body.totalExpenses).toBe(45000);
      expect(mockPrisma.financeExpense.aggregate).toHaveBeenCalledWith({
        where: {
          organizationId: ORG_A,
          status: { in: ["APPROVED", "REIMBURSED"] },
        },
        _sum: { amount: true },
      });
    });
  });

  describe("8. DELETE /finance/expenses/delete-expense/:id (Immutability & Audit Trail Preservation)", () => {
    it("disables permanent deletion of expense claims, preserves records, and returns 400", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-del-1",
        organizationId: ORG_A,
        status: "PENDING",
      });

      const res = await request(app)
        .delete("/finance/expenses/delete-expense/exp-del-1")
        .set(authA)
        .expect(400);

      expect(res.body.code).toBe("DELETION_DISABLED");
      expect(res.body.message).toContain("Permanent deletion of expense claims is disabled");
      // Verify prisma delete was NEVER called
      expect(mockPrisma.financeExpense.delete).not.toHaveBeenCalled();
    });

    it("returns 404 when deleting an expense that does not exist in the tenant organization", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .delete("/finance/expenses/delete-expense/non-existent-id")
        .set(authA)
        .expect(404);

      expect(res.body.message).toBe("Expense not found");
      expect(mockPrisma.financeExpense.delete).not.toHaveBeenCalled();
    });
  });

  describe("9. GET /finance/expenses/get-expense/:id (Audit Status & Rejection Visibility)", () => {
    it("returns expense with isRejected: true and rejectionReason for rejected claim", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-rej-lookup",
        organizationId: ORG_A,
        status: "PENDING",
        amount: 450,
        category: "OFFICE",
      });

      mockPrisma.auditLog.findMany.mockResolvedValue([
        {
          id: "audit-rej-1",
          organizationId: ORG_A,
          action: "EXPENSE_REJECTED",
          metadata: {
            expenseId: "exp-rej-lookup",
            reason: "Receipt illegible",
          },
          createdAt: new Date(),
        },
      ]);

      const res = await request(app)
        .get("/finance/expenses/get-expense/exp-rej-lookup")
        .set(authA)
        .expect(200);

      expect(res.body.id).toBe("exp-rej-lookup");
      expect(res.body.isRejected).toBe(true);
      expect(res.body.rejectionReason).toBe("Receipt illegible");
      expect(res.body.isReversed).toBe(false);
    });

    it("returns 404 when expense is not found", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get("/finance/expenses/get-expense/not-found-id")
        .set(authA)
        .expect(404);

      expect(res.body.message).toBe("Expense not found");
    });
  });

  describe("10. PATCH /finance/expenses/update-expense/:id (Immutability & Rejection Guards)", () => {
    it("blocks updating an approved expense (400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-app-mod",
        organizationId: ORG_A,
        status: "APPROVED",
        submittedById: USER_A,
      });

      const res = await request(app)
        .patch("/finance/expenses/update-expense/exp-app-mod")
        .set(authA)
        .send({ amount: 999 })
        .expect(400);

      expect(res.body.message).toContain("Cannot modify an expense that has already been approved or reimbursed");
    });

    it("blocks updating a rejected expense (400)", async () => {
      mockPrisma.financeExpense.findFirst.mockResolvedValue({
        id: "exp-rej-mod",
        organizationId: ORG_A,
        status: "PENDING",
        submittedById: USER_A,
      });

      mockPrisma.auditLog.findMany.mockResolvedValue([
        {
          id: "audit-rej-2",
          organizationId: ORG_A,
          action: "EXPENSE_REJECTED",
          metadata: { expenseId: "exp-rej-mod", reason: "Rejected claim" },
          createdAt: new Date(),
        },
      ]);

      const res = await request(app)
        .patch("/finance/expenses/update-expense/exp-rej-mod")
        .set(authA)
        .send({ amount: 999 })
        .expect(400);

      expect(res.body.message).toContain("Cannot modify a rejected expense claim");
    });
  });
});
