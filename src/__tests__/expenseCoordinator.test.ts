import { FinanceExpenseCategory, FinanceExpenseStatus } from "@prisma/client";
import { AppError } from "../shared/error";

// In-Memory Database Store for Deterministic Expense Coordinator Testing
interface StoreData {
  financeExpenses: Map<string, any>;
  externalExpenses: Map<string, any>;
  auditLogs: any[];
}

function createInMemoryStore(): StoreData {
  return {
    financeExpenses: new Map(),
    externalExpenses: new Map(),
    auditLogs: [],
  };
}

let store: StoreData;

const mockPrismaClient: any = {
  financeExpense: {
    create: jest.fn(async (args: any) => {
      const id = args.data.id || `fexp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const record = {
        id,
        ...args.data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      store.financeExpenses.set(id, record);
      return { ...record };
    }),
    findFirst: jest.fn(async (args: any) => {
      for (const e of store.financeExpenses.values()) {
        let match = true;
        if (args.where.id && e.id !== args.where.id) match = false;
        if (args.where.organizationId && e.organizationId !== args.where.organizationId) match = false;
        if (match) return { ...e };
      }
      return null;
    }),
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.financeExpenses.values());
      if (args.where) {
        if (args.where.organizationId) {
          results = results.filter((e) => e.organizationId === args.where.organizationId);
        }
        if (args.where.submittedById) {
          results = results.filter((e) => e.submittedById === args.where.submittedById);
        }
        if (args.where.category) {
          results = results.filter((e) => e.category === args.where.category);
        }
        if (args.where.amount) {
          results = results.filter((e) => e.amount === args.where.amount);
        }
        if (args.where.status) {
          if (typeof args.where.status === "string") {
            results = results.filter((e) => e.status === args.where.status);
          } else if (args.where.status.in && Array.isArray(args.where.status.in)) {
            results = results.filter((e) => args.where.status.in.includes(e.status));
          }
        }
        if (args.where.createdAt?.gte) {
          results = results.filter((e) => e.createdAt >= args.where.createdAt.gte);
        }
      }
      return results.map((e) => ({ ...e }));
    }),
    update: jest.fn(async (args: any) => {
      const record = store.financeExpenses.get(args.where.id);
      if (!record) throw new Error("FinanceExpense not found in store");
      const updated = {
        ...record,
        ...args.data,
        updatedAt: new Date(),
      };
      store.financeExpenses.set(record.id, updated);
      return { ...updated };
    }),
  },

  expense: {
    findMany: jest.fn(async (args: any) => {
      let results = Array.from(store.externalExpenses.values());
      if (args.where?.organizationId) {
        results = results.filter((e) => e.organizationId === args.where.organizationId);
      }
      return results.map((e) => ({ ...e }));
    }),
  },

  auditLog: {
    create: jest.fn(async (args: any) => {
      const id = `audit-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const record = {
        id,
        ...args.data,
        createdAt: new Date(),
      };
      store.auditLogs.push(record);
      return { ...record };
    }),
    findMany: jest.fn(async (args: any) => {
      let results = [...store.auditLogs];
      if (args.where) {
        if (args.where.organizationId) {
          results = results.filter((a) => a.organizationId === args.where.organizationId);
        }
        if (args.where.action) {
          if (typeof args.where.action === "string") {
            results = results.filter((a) => a.action === args.where.action);
          } else if (args.where.action.in && Array.isArray(args.where.action.in)) {
            results = results.filter((a) => args.where.action.in.includes(a.action));
          }
        }
      }
      return results.map((a) => ({ ...a }));
    }),
  },

  $transaction: jest.fn(async (fn: any) => fn(mockPrismaClient)),
};

jest.mock("../lib/prisma", () => ({
  prisma: mockPrismaClient,
}));

import {
  createExpense,
  updateExpense,
  approveExpense,
  rejectExpense,
  reimburseExpense,
  reverseExpense,
  getExpenseAuditHistory,
  reconcilePnLExpenses,
  ActorContext,
} from "../services/finance/expenseCoordinator.service";

describe("Stage 5: Finance Portal Expense Reconciliation & Reversal", () => {
  const ORG_A = "org-alpha-100";
  const ORG_B = "org-beta-200";
  const USER_1 = "user-emp-1";
  const USER_2 = "user-emp-2";
  const FINANCE_MGR = "user-mgr-finance";

  const emp1Context: ActorContext = {
    userId: USER_1,
    organizationId: ORG_A,
    role: "FINANCE_EXECUTIVE",
    canApprove: false,
  };

  const emp2Context: ActorContext = {
    userId: USER_2,
    organizationId: ORG_A,
    role: "FINANCE_EXECUTIVE",
    canApprove: false,
  };

  const mgrContext: ActorContext = {
    userId: FINANCE_MGR,
    organizationId: ORG_A,
    role: "CFO",
    canApprove: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    store = createInMemoryStore();
  });

  describe("1. Expense Creation & Duplicate Detection", () => {
    it("creates a valid pending expense and emits an immutable EXPENSE_CREATED audit log", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.TRAVEL,
          amount: 450.75,
          description: "Client site visit travel",
          expenseDate: "2026-11-20",
        },
        emp1Context
      );

      expect(expense.id).toBeDefined();
      expect(expense.organizationId).toBe(ORG_A);
      expect(expense.submittedById).toBe(USER_1);
      expect(expense.category).toBe(FinanceExpenseCategory.TRAVEL);
      expect(expense.amount).toBe(450.75);
      expect(expense.status).toBe(FinanceExpenseStatus.PENDING);

      // Verify AuditLog
      expect(store.auditLogs).toHaveLength(1);
      expect(store.auditLogs[0]).toMatchObject({
        action: "EXPENSE_CREATED",
        userId: USER_1,
        organizationId: ORG_A,
        metadata: {
          expenseId: expense.id,
          amount: 450.75,
          category: FinanceExpenseCategory.TRAVEL,
          submittedById: USER_1,
        },
      });
    });

    it("rejects non-positive expense amounts", async () => {
      await expect(
        createExpense(
          {
            category: FinanceExpenseCategory.OFFICE,
            amount: 0,
            expenseDate: "2026-11-20",
          },
          emp1Context
        )
      ).rejects.toThrow("Expense amount must be a positive number.");

      await expect(
        createExpense(
          {
            category: FinanceExpenseCategory.OFFICE,
            amount: -50,
            expenseDate: "2026-11-20",
          },
          emp1Context
        )
      ).rejects.toThrow("Expense amount must be a positive number.");
    });

    it("detects rapid duplicate submissions within 60 seconds and rejects with 400", async () => {
      // First submission
      await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 120,
          description: "Office supplies",
          expenseDate: "2026-11-25",
        },
        emp1Context
      );

      // Rapid duplicate submission
      await expect(
        createExpense(
          {
            category: FinanceExpenseCategory.OFFICE,
            amount: 120,
            description: "Office supplies duplicate",
            expenseDate: "2026-11-25",
          },
          emp1Context
        )
      ).rejects.toThrow(/Duplicate expense submission detected/);
    });
  });

  describe("2. Expense Modification & Author Isolation", () => {
    it("allows the submitter to update their own PENDING claim and logs EXPENSE_UPDATED", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 200,
          description: "Initial desk supplies",
          expenseDate: "2026-11-20",
        },
        emp1Context
      );

      const updated = await updateExpense(
        expense.id,
        {
          amount: 250,
          description: "Updated desk supplies with monitors",
        },
        emp1Context
      );

      expect(updated.amount).toBe(250);
      expect(updated.description).toBe("Updated desk supplies with monitors");

      // Verify AuditLog has EXPENSE_CREATED and EXPENSE_UPDATED
      expect(store.auditLogs).toHaveLength(2);
      expect(store.auditLogs[1]).toMatchObject({
        action: "EXPENSE_UPDATED",
        userId: USER_1,
        metadata: {
          expenseId: expense.id,
          previousValues: {
            amount: 200,
            description: "Initial desk supplies",
          },
          newValues: {
            amount: 250,
            description: "Updated desk supplies with monitors",
          },
        },
      });
    });

    it("enforces author isolation: blocks user 2 from modifying user 1's claim (403)", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.TRAVEL,
          amount: 300,
          expenseDate: "2026-11-20",
        },
        emp1Context
      );

      await expect(
        updateExpense(expense.id, { amount: 350 }, emp2Context)
      ).rejects.toThrow("You do not have permission to modify another user's expense claim");
    });

    it("allows manager with approve privileges to update a pending claim", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.MARKETING,
          amount: 500,
          expenseDate: "2026-11-20",
        },
        emp1Context
      );

      const updated = await updateExpense(
        expense.id,
        { amount: 480, description: "Corrected budget limit by manager" },
        mgrContext
      );

      expect(updated.amount).toBe(480);
    });

    it("rejects modifying an already APPROVED or REIMBURSED expense (400)", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.MARKETING,
          amount: 500,
          expenseDate: "2026-11-20",
        },
        emp1Context
      );

      await approveExpense(expense.id, mgrContext);

      await expect(
        updateExpense(expense.id, { amount: 600 }, emp1Context)
      ).rejects.toThrow("Cannot modify an expense that has already been approved or reimbursed");
    });
  });

  describe("3. Approval Lifecycle & Validation", () => {
    it("approves a PENDING expense, transitions status to APPROVED, and logs EXPENSE_APPROVED", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.TRAVEL,
          amount: 1500,
          expenseDate: "2026-11-22",
        },
        emp1Context
      );

      const approved = await approveExpense(expense.id, mgrContext);
      expect(approved.status).toBe(FinanceExpenseStatus.APPROVED);

      // Verify AuditLog
      const approveLog = store.auditLogs.find((l) => l.action === "EXPENSE_APPROVED");
      expect(approveLog).toBeDefined();
      expect(approveLog.metadata).toMatchObject({
        expenseId: expense.id,
        amount: 1500,
        approvedBy: FINANCE_MGR,
      });
    });

    it("handles idempotent approval without re-logging or corrupting state", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 100,
          expenseDate: "2026-11-22",
        },
        emp1Context
      );

      await approveExpense(expense.id, mgrContext);
      const approveCount1 = store.auditLogs.filter((l) => l.action === "EXPENSE_APPROVED").length;
      expect(approveCount1).toBe(1);

      // Repeat approval
      const secondCall = await approveExpense(expense.id, mgrContext);
      expect(secondCall.status).toBe(FinanceExpenseStatus.APPROVED);
      const approveCount2 = store.auditLogs.filter((l) => l.action === "EXPENSE_APPROVED").length;
      expect(approveCount2).toBe(1);
    });

    it("rejects approving an already REIMBURSED expense", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.TRAVEL,
          amount: 250,
          expenseDate: "2026-11-22",
        },
        emp1Context
      );

      await approveExpense(expense.id, mgrContext);
      await reimburseExpense(expense.id, { method: "BANK_TRANSFER" }, mgrContext);

      await expect(approveExpense(expense.id, mgrContext)).rejects.toThrow(
        "Cannot approve an expense that has already been reimbursed"
      );
    });
  });

  describe("4. Expense Rejection Workflow", () => {
    it("rejects an expense claim, preserves the record, and emits an immutable EXPENSE_REJECTED audit log", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OTHER,
          amount: 800,
          description: "Personal item claimed in error",
          expenseDate: "2026-11-18",
        },
        emp1Context
      );

      const res = await rejectExpense(
        expense.id,
        { reason: "Non-business personal expenditure" },
        mgrContext
      );

      expect(res.success).toBe(true);
      expect(res.auditLogged).toBe(true);

      // Original record is strictly preserved!
      const stored = store.financeExpenses.get(expense.id);
      expect(stored).toBeDefined();
      expect(stored.amount).toBe(800);

      // AuditLog contains EXPENSE_REJECTED
      const rejectLog = store.auditLogs.find((l) => l.action === "EXPENSE_REJECTED");
      expect(rejectLog).toBeDefined();
      expect(rejectLog.metadata).toMatchObject({
        expenseId: expense.id,
        reason: "Non-business personal expenditure",
        submitterId: USER_1,
        actorId: FINANCE_MGR,
        schemaStatusMutationDeferred: true,
      });
    });

    it("blocks approval or reimbursement of a rejected expense", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OTHER,
          amount: 300,
          expenseDate: "2026-11-18",
        },
        emp1Context
      );

      await rejectExpense(expense.id, { reason: "Duplicate submission" }, mgrContext);

      await expect(approveExpense(expense.id, mgrContext)).rejects.toThrow(
        "Cannot approve a rejected expense claim"
      );

      await expect(
        reimburseExpense(expense.id, { method: "CASH" }, mgrContext)
      ).rejects.toThrow("Cannot reimburse a rejected expense claim");
    });

    it("rejects rejecting an already REIMBURSED expense", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.TRAVEL,
          amount: 150,
          expenseDate: "2026-11-18",
        },
        emp1Context
      );

      await approveExpense(expense.id, mgrContext);
      await reimburseExpense(expense.id, { method: "CASH" }, mgrContext);

      await expect(
        rejectExpense(expense.id, { reason: "Attempt reject after paid" }, mgrContext)
      ).rejects.toThrow("Cannot reject an expense that has already been reimbursed");
    });

    it("blocks modifying a rejected expense claim", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 250,
          expenseDate: "2026-11-18",
        },
        emp1Context
      );

      await rejectExpense(expense.id, { reason: "Invalid receipt" }, mgrContext);

      await expect(
        updateExpense(expense.id, { amount: 200 }, emp1Context)
      ).rejects.toThrow("Cannot modify a rejected expense claim");
    });

    it("blocks reversing a rejected expense claim", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 250,
          expenseDate: "2026-11-18",
        },
        emp1Context
      );

      await rejectExpense(expense.id, { reason: "Invalid receipt" }, mgrContext);

      await expect(
        reverseExpense(expense.id, { reason: "Reversal attempt" }, mgrContext)
      ).rejects.toThrow();
    });
  });

  describe("5. Reimbursement Workflow & Disbursement Details", () => {
    it("reimburses an APPROVED expense with disbursement details and emits EXPENSE_REIMBURSED", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.TRAVEL,
          amount: 600,
          expenseDate: "2026-11-15",
        },
        emp1Context
      );

      await approveExpense(expense.id, mgrContext);

      const reimbursed = await reimburseExpense(
        expense.id,
        {
          method: "BANK_TRANSFER",
          reference: "NEFT-20261130-9941",
          notes: "Processed via HDFC corporate batch",
        },
        mgrContext
      );

      expect(reimbursed.status).toBe(FinanceExpenseStatus.REIMBURSED);

      const reimburseLog = store.auditLogs.find((l) => l.action === "EXPENSE_REIMBURSED");
      expect(reimburseLog).toBeDefined();
      expect(reimburseLog.metadata).toMatchObject({
        expenseId: expense.id,
        amount: 600,
        reimbursedBy: FINANCE_MGR,
        method: "BANK_TRANSFER",
        reference: "NEFT-20261130-9941",
      });
    });

    it("enforces that unapproved PENDING claims cannot be reimbursed", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 150,
          expenseDate: "2026-11-15",
        },
        emp1Context
      );

      await expect(
        reimburseExpense(expense.id, { method: "CASH" }, mgrContext)
      ).rejects.toThrow("Cannot reimburse an expense with status PENDING. Expense must be approved before reimbursement.");
    });
  });

  describe("6. Expense Reversal Workflow", () => {
    it("reverses a reimbursed expense, preserves original record, and records EXPENSE_REVERSED in AuditLog", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.SALARY,
          amount: 2000,
          expenseDate: "2026-11-10",
        },
        emp1Context
      );

      await approveExpense(expense.id, mgrContext);
      await reimburseExpense(expense.id, { method: "BANK_TRANSFER" }, mgrContext);

      const res = await reverseExpense(
        expense.id,
        { reason: "Payout bounced due to incorrect IFSC code" },
        mgrContext
      );

      expect(res.success).toBe(true);
      expect(res.reversalAuditLogged).toBe(true);

      // Verify original record is strictly preserved
      const stored = store.financeExpenses.get(expense.id);
      expect(stored.amount).toBe(2000);
      expect(stored.status).toBe(FinanceExpenseStatus.REIMBURSED);

      // Verify AuditLog
      const revLog = store.auditLogs.find((l) => l.action === "EXPENSE_REVERSED");
      expect(revLog).toBeDefined();
      expect(revLog.metadata).toMatchObject({
        expenseId: expense.id,
        reason: "Payout bounced due to incorrect IFSC code",
        originalAmount: 2000,
        reversedBy: FINANCE_MGR,
        ledgerReversalDeferred: true,
      });
    });

    it("rejects reversing a PENDING expense that was never approved or reimbursed", async () => {
      const expense = await createExpense(
        {
          category: FinanceExpenseCategory.OFFICE,
          amount: 100,
          expenseDate: "2026-11-10",
        },
        emp1Context
      );

      await expect(
        reverseExpense(expense.id, { reason: "Premature reversal" }, mgrContext)
      ).rejects.toThrow("Cannot reverse a pending expense claim that has not been approved or reimbursed.");
    });
  });

  describe("7. Audit History Retrieval", () => {
    it("returns complete chronological audit history for an expense", async () => {
      const expense = await createExpense(
        { category: FinanceExpenseCategory.TRAVEL, amount: 500, expenseDate: "2026-11-12" },
        emp1Context
      );
      await updateExpense(expense.id, { amount: 550 }, emp1Context);
      await approveExpense(expense.id, mgrContext);
      await reimburseExpense(expense.id, { method: "CASH" }, mgrContext);

      const history = await getExpenseAuditHistory(expense.id, ORG_A);
      expect(history.length).toBe(4);
      const actions = history.map((h) => h.action);
      expect(actions).toContain("EXPENSE_CREATED");
      expect(actions).toContain("EXPENSE_UPDATED");
      expect(actions).toContain("EXPENSE_APPROVED");
      expect(actions).toContain("EXPENSE_REIMBURSED");
    });
  });

  describe("8. P&L Reporting & Reconciliation", () => {
    it("consolidates external and approved internal expenses while excluding PENDING claims", async () => {
      // 1. External bank feed expenses
      store.externalExpenses.set("ext-1", {
        id: "ext-1",
        organizationId: ORG_A,
        amount: 10000,
        date: new Date("2026-11-01"),
        sourceSystem: "QUICKBOOKS",
      });

      // 2. Approved internal claim
      const expApproved = await createExpense(
        { category: FinanceExpenseCategory.TRAVEL, amount: 2500, expenseDate: "2026-11-05" },
        emp1Context
      );
      await approveExpense(expApproved.id, mgrContext);

      // 3. Reimbursed internal claim
      const expReimbursed = await createExpense(
        { category: FinanceExpenseCategory.OFFICE, amount: 1500, expenseDate: "2026-11-10" },
        emp1Context
      );
      await approveExpense(expReimbursed.id, mgrContext);
      await reimburseExpense(expReimbursed.id, { method: "BANK_TRANSFER" }, mgrContext);

      // 4. PENDING internal claim (should be EXCLUDED)
      await createExpense(
        { category: FinanceExpenseCategory.MARKETING, amount: 4000, expenseDate: "2026-11-15" },
        emp1Context
      );

      const pnl = await reconcilePnLExpenses(ORG_A);

      expect(pnl.externalExpensesTotal).toBe(10000);
      expect(pnl.internalExpensesTotal).toBe(4000); // 2500 + 1500 (excludes 4000 pending)
      expect(pnl.totalExpenses).toBe(14000);
      expect(pnl.internalExpensesCount).toBe(2);
      expect(pnl.externalExpensesCount).toBe(1);
    });

    it("excludes rejected and reversed expenses from P&L financial totals", async () => {
      // Approved expense that later gets rejected
      const expReject = await createExpense(
        { category: FinanceExpenseCategory.OTHER, amount: 800, expenseDate: "2026-11-10" },
        emp1Context
      );
      await rejectExpense(expReject.id, { reason: "Rejected claim" }, mgrContext);

      // Reimbursed expense that gets reversed
      const expRev = await createExpense(
        { category: FinanceExpenseCategory.TRAVEL, amount: 1200, expenseDate: "2026-11-10" },
        emp1Context
      );
      await approveExpense(expRev.id, mgrContext);
      await reimburseExpense(expRev.id, { method: "BANK_TRANSFER" }, mgrContext);
      await reverseExpense(expRev.id, { reason: "Disbursement error" }, mgrContext);

      const pnl = await reconcilePnLExpenses(ORG_A);
      // Both rejected and reversed claims must not be included
      expect(pnl.internalExpensesTotal).toBe(0);
      expect(pnl.totalExpenses).toBe(0);
    });

    it("flags uncertain duplicate matches within 3 days without silently dropping", async () => {
      // External feed has an expense of ₹5000 on 2026-11-10
      store.externalExpenses.set("ext-dup-check", {
        id: "ext-dup-check",
        organizationId: ORG_A,
        amount: 5000,
        date: new Date("2026-11-10"),
        sourceSystem: "BANK_FEED",
      });

      // Internal portal has an approved claim of exactly ₹5000 on 2026-11-11 (1 day difference)
      const intClaim = await createExpense(
        { category: FinanceExpenseCategory.OFFICE, amount: 5000, expenseDate: "2026-11-11" },
        emp1Context
      );
      await approveExpense(intClaim.id, mgrContext);

      const pnl = await reconcilePnLExpenses(ORG_A);

      expect(pnl.flaggedDuplicates).toHaveLength(1);
      expect(pnl.flaggedDuplicates[0]).toMatchObject({
        externalExpenseId: "ext-dup-check",
        financeExpenseId: intClaim.id,
        amount: 5000,
        differenceDays: 1,
      });
      expect(pnl.flaggedDuplicates[0].reason).toContain("Potential duplicate");
    });

    it("enforces multi-tenant isolation: Org A cannot see Org B expenses", async () => {
      // Org B expense
      const orgBContext: ActorContext = {
        userId: "user-b",
        organizationId: ORG_B,
        role: "CFO",
        canApprove: true,
      };
      const expB = await createExpense(
        { category: FinanceExpenseCategory.TRAVEL, amount: 9999, expenseDate: "2026-11-01" },
        orgBContext
      );
      await approveExpense(expB.id, orgBContext);

      // Query Org A
      const pnlA = await reconcilePnLExpenses(ORG_A);
      expect(pnlA.totalExpenses).toBe(0);

      // Query Org B
      const pnlB = await reconcilePnLExpenses(ORG_B);
      expect(pnlB.totalExpenses).toBe(9999);
    });

    it("quantifies duplicate metrics and allows accountant to resolve duplicate via rejection", async () => {
      // 1. External feed expense of ₹3000 on 2026-11-12
      store.externalExpenses.set("ext-legit", {
        id: "ext-legit",
        organizationId: ORG_A,
        amount: 3000,
        date: new Date("2026-11-12"),
        sourceSystem: "BANK_FEED",
      });

      // 2. Internal claim of matching ₹3000 on 2026-11-13 (1 day apart)
      const internalClaim = await createExpense(
        { category: FinanceExpenseCategory.TRAVEL, amount: 3000, expenseDate: "2026-11-13" },
        emp1Context
      );
      await approveExpense(internalClaim.id, mgrContext);

      // Both are included in baseline totals (similarity != proof of duplicate), but duplicate exposure is quantified
      const initialPnl = await reconcilePnLExpenses(ORG_A);
      expect(initialPnl.totalExpenses).toBe(6000); // 3000 + 3000 (not silently dropped!)
      expect(initialPnl.flaggedDuplicates).toHaveLength(1);
      expect(initialPnl.potentialDuplicateAmount).toBe(3000);
      expect(initialPnl.adjustedExpensesIfDuplicatesExcluded).toBe(3000);

      // 3. Accountant reviews flagged duplicate and determines the employee mistakenly claimed a corporate-paid hotel.
      // Accountant executes the Stage 5 rejection workflow on the internal claim.
      await rejectExpense(internalClaim.id, { reason: "Duplicate of corporate card bank feed ext-legit" }, mgrContext);

      // 4. Subsequent P&L run cleanly reflects the resolution:
      const updatedPnl = await reconcilePnLExpenses(ORG_A);
      expect(updatedPnl.totalExpenses).toBe(3000); // Only external expense remains
      expect(updatedPnl.internalExpensesTotal).toBe(0);
      expect(updatedPnl.flaggedDuplicates).toHaveLength(0);
      expect(updatedPnl.potentialDuplicateAmount).toBe(0);
      expect(updatedPnl.adjustedExpensesIfDuplicatesExcluded).toBe(3000);
    });
  });
});
