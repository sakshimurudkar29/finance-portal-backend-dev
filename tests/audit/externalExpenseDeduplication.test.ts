import { AppError } from "../../src/shared/error";

// In-Memory Database Store simulating Prisma with unique constraint on Expense.externalId
interface ExpenseRecord {
  id: string;
  organizationId: string;
  externalId: string | null;
  sourceSystem: string;
  date: Date;
  amount: number;
  currency: string;
  category: string | null;
  createdAt: Date;
  updatedAt: Date;
}

let expenses: Map<string, ExpenseRecord>;

const mockPrismaClient: any = {
  expense: {
    create: jest.fn(async (args: any) => {
      const id = args.data.id || `exp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const externalId = args.data.externalId ?? null;

      // Simulate database-level UNIQUE constraint on Expense.externalId
      if (externalId !== null) {
        for (const existing of expenses.values()) {
          if (existing.externalId === externalId) {
            const err: any = new Error(`Unique constraint failed on the fields: (\`externalId\`)`);
            err.code = "P2002";
            err.meta = { target: ["externalId"] };
            throw err;
          }
        }
      }

      const record: ExpenseRecord = {
        id,
        organizationId: args.data.organizationId,
        externalId,
        sourceSystem: args.data.sourceSystem || "UPLOAD",
        date: args.data.date instanceof Date ? args.data.date : new Date(args.data.date),
        amount: Number(args.data.amount),
        currency: (args.data.currency || "USD").toUpperCase(),
        category: args.data.category || null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      expenses.set(id, record);
      return { ...record };
    }),

    findFirst: jest.fn(async (args: any) => {
      for (const e of expenses.values()) {
        let match = true;
        if (args.where?.id && e.id !== args.where.id) match = false;
        if (args.where?.organizationId && e.organizationId !== args.where.organizationId) match = false;
        if (args.where?.externalId !== undefined && e.externalId !== args.where.externalId) match = false;
        if (match) return { ...e };
      }
      return null;
    }),

    findMany: jest.fn(async (args: any) => {
      let results = Array.from(expenses.values());
      if (args.where?.organizationId) {
        results = results.filter((e) => e.organizationId === args.where.organizationId);
      }
      if (args.where?.externalId) {
        results = results.filter((e) => e.externalId === args.where.externalId);
      }
      return results.map((e) => ({ ...e }));
    }),
  },
};

jest.mock("../../src/lib/prisma", () => ({
  prisma: mockPrismaClient,
}));

import { ingestExternalExpense } from "../../src/services/finance/expenseCoordinator.service";

describe("Stage 6D — External Expense Ingestion Idempotency & Concurrency Safeguards", () => {
  const orgA = "org-test-alpha";
  const orgB = "org-test-bravo";

  beforeEach(() => {
    expenses = new Map();
    jest.clearAllMocks();
  });

  describe("1. Deterministic Batch Deduplication (File Re-Upload)", () => {
    it("ingests rows on first upload and skips all rows idempotently on identical re-upload", async () => {
      const batchHash = "batch-hash-abc12345";
      const rows = [
        { amount: 120.5, category: "Software", rowIndex: 0 },
        { amount: 45.0, category: "Meals", rowIndex: 1 },
        { amount: 350.0, category: "Hardware", rowIndex: 2 },
      ];

      // First upload: 3 records created
      const firstUploadResults = [];
      for (const row of rows) {
        const res = await ingestExternalExpense({
          organizationId: orgA,
          amount: row.amount,
          category: row.category,
          date: new Date("2026-03-10"),
          batchHash,
          rowIndex: row.rowIndex,
        });
        firstUploadResults.push(res);
      }

      expect(firstUploadResults).toHaveLength(3);
      for (const r of firstUploadResults) {
        expect(r.isDuplicate).toBe(false);
        expect(r.status).toBe("CREATED");
      }
      expect(expenses.size).toBe(3);

      // Second upload with identical file hash and row indexes: all 3 skipped as duplicates
      const secondUploadResults = [];
      for (const row of rows) {
        const res = await ingestExternalExpense({
          organizationId: orgA,
          amount: row.amount,
          category: row.category,
          date: new Date("2026-03-10"),
          batchHash,
          rowIndex: row.rowIndex,
        });
        secondUploadResults.push(res);
      }

      expect(secondUploadResults).toHaveLength(3);
      for (const r of secondUploadResults) {
        expect(r.isDuplicate).toBe(true);
        expect(r.status).toBe("IDEMPOTENT_REPLAY");
      }
      // Expense table count must remain strictly 3
      expect(expenses.size).toBe(3);
    });
  });

  describe("2. Concurrent Ingestion with Database P2002 Race Handling", () => {
    it("handles concurrent ingestion races cleanly and returns idempotent replay without double-creation", async () => {
      const rawExternalId = "bank-txn-9999";
      const payload = {
        organizationId: orgA,
        amount: 250.0,
        currency: "USD",
        date: new Date("2026-03-12"),
        category: "Office Supplies",
        externalId: rawExternalId,
      };

      // Execute two identical requests concurrently
      const [res1, res2] = await Promise.all([
        ingestExternalExpense(payload),
        ingestExternalExpense(payload),
      ]);

      // Exactly one was CREATED and one was IDEMPOTENT_REPLAY
      const createdCount = [res1, res2].filter((r) => r.status === "CREATED").length;
      const replayCount = [res1, res2].filter((r) => r.status === "IDEMPOTENT_REPLAY").length;

      expect(createdCount).toBe(1);
      expect(replayCount).toBe(1);

      // Both returned the exact same expense record
      expect(res1.expense.id).toBe(res2.expense.id);
      expect(res1.expense.amount).toBe(250.0);
      expect(expenses.size).toBe(1);
    });
  });

  describe("3. Preservation of Legitimate Identical Rows within Same Batch", () => {
    it("preserves multiple identical transactions occurring within the same batch at distinct row indexes", async () => {
      const batchHash = "batch-hash-rideshare";
      // E.g. two separate $15.00 Uber trips on the same day
      const row0 = {
        organizationId: orgA,
        amount: 15.0,
        currency: "USD",
        date: new Date("2026-03-15"),
        category: "Transportation",
        batchHash,
        rowIndex: 0,
      };
      const row1 = {
        organizationId: orgA,
        amount: 15.0,
        currency: "USD",
        date: new Date("2026-03-15"),
        category: "Transportation",
        batchHash,
        rowIndex: 1,
      };

      const res0 = await ingestExternalExpense(row0);
      const res1 = await ingestExternalExpense(row1);

      expect(res0.isDuplicate).toBe(false);
      expect(res1.isDuplicate).toBe(false);
      expect(res0.expense.id).not.toBe(res1.expense.id);
      expect(res0.expense.externalId).toBe(`${orgA}:upload:${batchHash}:r0`);
      expect(res1.expense.externalId).toBe(`${orgA}:upload:${batchHash}:r1`);
      expect(expenses.size).toBe(2);
    });
  });

  describe("4. Payload Parity & Conflict Protection", () => {
    it("throws 409 Conflict if an existing externalId is presented with a different amount", async () => {
      await ingestExternalExpense({
        organizationId: orgA,
        amount: 500.0,
        currency: "USD",
        date: new Date("2026-03-01"),
        externalId: "TXN-CONFLICT-TEST",
      });

      await expect(
        ingestExternalExpense({
          organizationId: orgA,
          amount: 750.0, // Conflicting amount!
          currency: "USD",
          date: new Date("2026-03-01"),
          externalId: "TXN-CONFLICT-TEST",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 409,
          message: expect.stringContaining("Conflicting financial data"),
        })
      );
    });

    it("throws 409 Conflict if an existing externalId is presented with a different currency", async () => {
      await ingestExternalExpense({
        organizationId: orgA,
        amount: 500.0,
        currency: "USD",
        date: new Date("2026-03-01"),
        externalId: "TXN-CURRENCY-TEST",
      });

      await expect(
        ingestExternalExpense({
          organizationId: orgA,
          amount: 500.0,
          currency: "EUR", // Conflicting currency!
          date: new Date("2026-03-01"),
          externalId: "TXN-CURRENCY-TEST",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 409,
          message: expect.stringContaining("Conflicting financial data"),
        })
      );
    });

    it("throws 409 Conflict if an existing externalId is presented with a different date", async () => {
      await ingestExternalExpense({
        organizationId: orgA,
        amount: 500.0,
        currency: "USD",
        date: new Date("2026-03-01"),
        externalId: "TXN-DATE-TEST",
      });

      await expect(
        ingestExternalExpense({
          organizationId: orgA,
          amount: 500.0,
          currency: "USD",
          date: new Date("2026-03-15"), // Conflicting date!
          externalId: "TXN-DATE-TEST",
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 409,
          message: expect.stringContaining("Conflicting financial data"),
        })
      );
    });
  });

  describe("5. Multi-Tenant Organization Isolation", () => {
    it("ensures identical external IDs in different organizations do not collide", async () => {
      const commonTxnId = "COMMON-BANK-REF-001";

      const resA = await ingestExternalExpense({
        organizationId: orgA,
        amount: 100.0,
        currency: "USD",
        date: new Date("2026-03-20"),
        externalId: commonTxnId,
      });

      const resB = await ingestExternalExpense({
        organizationId: orgB,
        amount: 100.0,
        currency: "USD",
        date: new Date("2026-03-20"),
        externalId: commonTxnId,
      });

      expect(resA.isDuplicate).toBe(false);
      expect(resB.isDuplicate).toBe(false);
      expect(resA.expense.externalId).toBe(`${orgA}:ext:${commonTxnId}`);
      expect(resB.expense.externalId).toBe(`${orgB}:ext:${commonTxnId}`);
      expect(expenses.size).toBe(2);
    });
  });

  describe("6. Input Validation & Ad-Hoc Expenses", () => {
    it("creates ad-hoc expense without externalId or batchHash without constraint conflict", async () => {
      const res = await ingestExternalExpense({
        organizationId: orgA,
        amount: 75.0,
        currency: "USD",
        date: new Date("2026-03-22"),
        category: "Miscellaneous",
      });

      expect(res.isDuplicate).toBe(false);
      expect(res.expense.externalId).toBeNull();
      expect(res.expense.amount).toBe(75.0);
    });

    it("rejects non-positive amounts with 400 Bad Request", async () => {
      await expect(
        ingestExternalExpense({
          organizationId: orgA,
          amount: -10,
          date: new Date(),
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("positive number"),
        })
      );

      await expect(
        ingestExternalExpense({
          organizationId: orgA,
          amount: 0,
          date: new Date(),
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("positive number"),
        })
      );
    });

    it("rejects missing organizationId with 400 Bad Request", async () => {
      await expect(
        ingestExternalExpense({
          organizationId: "",
          amount: 50,
          date: new Date(),
        })
      ).rejects.toThrow(
        expect.objectContaining({
          statusCode: 400,
          message: expect.stringContaining("organizationId is required"),
        })
      );
    });
  });
});
