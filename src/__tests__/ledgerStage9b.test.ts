import express from "express";
import request from "supertest";

// Mock Prisma
const mockPrisma: any = {
  account: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  fiscalYear: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  accountingPeriod: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    count: jest.fn(),
  },
  generalLedgerSetting: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    upsert: jest.fn(),
  },
  auditLog: {
    create: jest.fn().mockResolvedValue({ id: "audit-1" }),
  },
  user: {
    findUnique: jest.fn(),
  },
  $transaction: jest.fn((callback: any) => {
    if (typeof callback === "function") {
      return callback(mockPrisma);
    }
    return Promise.all(callback);
  }),
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));

// Mock permission cache service
const mockGetCachedPermissions = jest.fn();
jest.mock("../services/rbac/permissionCache.service", () => ({
  getCachedPermissions: (...args: any[]) => mockGetCachedPermissions(...args),
}));

// Import application modules AFTER mocks
import { AccountType, NormalBalance, AccountingPeriodStatus, RevenueRecognitionPolicy } from "@prisma/client";
import { PERMISSIONS } from "../shared/constants/permissions";
import { requireAuth, requireOrganization, signAccessToken } from "../middleware/auth";
import { errorHandler } from "../middleware/errorHandler";
import { AccountService, validateNormalBalance, STANDARD_COA_TEMPLATE } from "../services/finance/account.service";
import { FiscalYearService } from "../services/finance/fiscalYear.service";
import { AccountingPeriodService } from "../services/finance/accountingPeriod.service";
import { LedgerSettingService } from "../services/finance/ledgerSetting.service";
import { ledgerRouter } from "../routes/finance/ledger";

// Build test express application
const app = express();
app.use(express.json());
app.use("/finance/ledger", requireAuth, requireOrganization, ledgerRouter);
app.use(errorHandler);

// Test fixtures
const orgA = "org-alpha-9b";
const orgB = "org-beta-9b";
const userAdminId = "user-admin-id";
const userStaffId = "user-staff-id";

const tokenAdminA = signAccessToken({ userId: userAdminId, role: "ADMIN", organizationId: orgA });
const tokenStaffA = signAccessToken({ userId: userStaffId, role: "EMPLOYEE", organizationId: orgA });
const tokenAdminB = signAccessToken({ userId: "user-admin-b", role: "ADMIN", organizationId: orgB });

const authAdminA = { Authorization: `Bearer ${tokenAdminA}` };
const authStaffA = { Authorization: `Bearer ${tokenStaffA}` };
const authAdminB = { Authorization: `Bearer ${tokenAdminB}` };

describe("STAGE 9B: General Ledger Foundation Test Suite", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // Default mock user resolution
    mockPrisma.user.findUnique.mockImplementation(({ where }: any) => {
      if (where.id === userAdminId) {
        return Promise.resolve({ id: userAdminId, organizationId: orgA, isActive: true, isSuspended: false });
      }
      if (where.id === userStaffId) {
        return Promise.resolve({ id: userStaffId, organizationId: orgA, isActive: true, isSuspended: false });
      }
      if (where.id === "user-admin-b") {
        return Promise.resolve({ id: "user-admin-b", organizationId: orgB, isActive: true, isSuspended: false });
      }
      if (where.id === "user-no-org") {
        return Promise.resolve({ id: "user-no-org", organizationId: null, isActive: true, isSuspended: false });
      }
      return Promise.resolve(null);
    });

    // Default: give Admin all ledger permissions
    mockGetCachedPermissions.mockImplementation(async (userId: string, orgId: string) => {
      if (userId === userAdminId || userId === "user-admin-b") {
        return Object.values(PERMISSIONS);
      }
      return []; // Staff has no permissions by default
    });
  });

  // =========================================================================
  // 1. CHART OF ACCOUNTS TESTS
  // =========================================================================
  describe("1. Chart of Accounts (COA)", () => {
    it("1.1 should create a standard account successfully with valid payload", async () => {
      mockPrisma.account.findUnique.mockResolvedValueOnce(null); // No existing code
      mockPrisma.account.create.mockResolvedValueOnce({
        id: "acc-1020",
        organizationId: orgA,
        accountCode: "1020",
        accountName: "HDFC Operating Bank Account",
        accountType: AccountType.ASSET,
        accountSubType: "CashAndCashEquivalents",
        normalBalance: NormalBalance.DEBIT,
        parentAccountId: null,
        isSystemAccount: false,
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authAdminA)
        .send({
          accountCode: "1020",
          accountName: "HDFC Operating Bank Account",
          accountType: "ASSET",
          accountSubType: "CashAndCashEquivalents",
          normalBalance: "DEBIT",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.accountCode).toBe("1020");
      expect(res.body.data.accountName).toBe("HDFC Operating Bank Account");
      expect(mockPrisma.account.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: orgA,
            accountCode: "1020",
            accountType: AccountType.ASSET,
            normalBalance: NormalBalance.DEBIT,
          }),
        })
      );
    });

    it("1.2 should reject duplicate account code in the same organization", async () => {
      mockPrisma.account.findUnique.mockResolvedValueOnce({
        id: "existing-acc",
        organizationId: orgA,
        accountCode: "1020",
      });

      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authAdminA)
        .send({
          accountCode: "1020",
          accountName: "Duplicate Bank Account",
          accountType: "ASSET",
          accountSubType: "CashAndCashEquivalents",
          normalBalance: "DEBIT",
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already exists in this organization/i);
      expect(mockPrisma.account.create).not.toHaveBeenCalled();
    });

    it("1.3 should allow duplicate account code across different organizations (multi-tenant isolation)", async () => {
      // In Org B, code "1020" does not exist yet
      mockPrisma.account.findUnique.mockResolvedValueOnce(null);
      mockPrisma.account.create.mockResolvedValueOnce({
        id: "acc-orgB-1020",
        organizationId: orgB,
        accountCode: "1020",
        accountName: "Org B HDFC Bank",
        accountType: AccountType.ASSET,
        accountSubType: "CashAndCashEquivalents",
        normalBalance: NormalBalance.DEBIT,
        isSystemAccount: false,
        isActive: true,
      });

      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authAdminB)
        .send({
          accountCode: "1020",
          accountName: "Org B HDFC Bank",
          accountType: "ASSET",
          accountSubType: "CashAndCashEquivalents",
          normalBalance: "DEBIT",
        });

      expect(res.status).toBe(201);
      expect(mockPrisma.account.findUnique).toHaveBeenCalledWith({
        where: {
          organizationId_accountCode: {
            organizationId: orgB,
            accountCode: "1020",
          },
        },
      });
      expect(mockPrisma.account.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ organizationId: orgB, accountCode: "1020" }),
        })
      );
    });

    it("1.4 should prevent fetching another tenant's account (returns 404)", async () => {
      mockPrisma.account.findFirst.mockResolvedValueOnce(null); // Scoped to orgA, so not found

      const res = await request(app)
        .get("/finance/ledger/accounts/acc-orgB-999")
        .set(authAdminA);

      expect(res.status).toBe(404);
      expect(mockPrisma.account.findFirst).toHaveBeenCalledWith({
        where: { id: "acc-orgB-999", organizationId: orgA },
        include: expect.any(Object),
      });
    });

    it("1.5 should validate normal balance matches account type rules (Asset with Credit is rejected)", async () => {
      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authAdminA)
        .send({
          accountCode: "1099",
          accountName: "Invalid Asset",
          accountType: "ASSET",
          accountSubType: "CurrentAsset",
          normalBalance: "CREDIT", // Invalid combination for ASSET!
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Invalid normal balance for ASSET/i);
    });

    it("1.6 should validate parent account belongs to the same organization", async () => {
      mockPrisma.account.findUnique.mockResolvedValueOnce(null); // code uniqueness check
      mockPrisma.account.findFirst.mockResolvedValueOnce(null); // parentAccount check scoped to orgA returns null

      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authAdminA)
        .send({
          accountCode: "1021",
          accountName: "Sub Account",
          accountType: "ASSET",
          accountSubType: "CashAndCashEquivalents",
          normalBalance: "DEBIT",
          parentAccountId: "foreign-org-parent-id",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Parent account does not exist or belongs to another organization/i);
    });

    it("1.7 should prevent circular parent-child relationships", async () => {
      // Mock existing account lookup, parent lookup, and hierarchy traversal
      mockPrisma.account.findFirst
        .mockResolvedValueOnce({
          id: "acc-root",
          organizationId: orgA,
          accountCode: "1000",
          accountName: "Current Assets",
          accountType: AccountType.ASSET,
          accountSubType: "CurrentAsset",
          normalBalance: NormalBalance.DEBIT,
          parentAccountId: null,
          isSystemAccount: false,
        })
        .mockResolvedValueOnce({
          id: "acc-child",
          organizationId: orgA,
          accountCode: "1020",
          accountName: "Cash",
          accountType: AccountType.ASSET,
          accountSubType: "CashAndCashEquivalents",
          normalBalance: NormalBalance.DEBIT,
          parentAccountId: "acc-root",
          isSystemAccount: false,
        })
        .mockResolvedValueOnce({
          id: "acc-child",
          parentAccountId: "acc-root",
        });

      // Trying to make acc-root's parent acc-child
      const res = await request(app)
        .patch("/finance/ledger/accounts/acc-root")
        .set(authAdminA)
        .send({
          parentAccountId: "acc-child",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Circular account hierarchy detected/i);
    });

    it("1.8 should prevent deletion of system accounts", async () => {
      mockPrisma.account.findFirst.mockResolvedValueOnce({
        id: "sys-acc-1",
        organizationId: orgA,
        accountCode: "1100",
        accountName: "Accounts Receivable",
        isSystemAccount: true,
        childAccounts: [],
      });

      const res = await request(app)
        .delete("/finance/ledger/accounts/sys-acc-1")
        .set(authAdminA);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/System accounts are permanent and cannot be deleted/i);
      expect(mockPrisma.account.delete).not.toHaveBeenCalled();
    });

    it("1.9 should allow deactivation of active non-system accounts", async () => {
      mockPrisma.account.findFirst.mockResolvedValueOnce({
        id: "acc-custom-1",
        organizationId: orgA,
        accountCode: "6999",
        accountName: "Temporary Expense",
        isSystemAccount: false,
        isActive: true,
      });
      mockPrisma.account.update.mockResolvedValueOnce({
        id: "acc-custom-1",
        organizationId: orgA,
        isActive: false,
      });

      const res = await request(app)
        .patch("/finance/ledger/accounts/acc-custom-1/status")
        .set(authAdminA)
        .send({ isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPrisma.account.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "acc-custom-1" },
          data: { isActive: false },
        })
      );
    });

    it("1.10 should reject account creation with invalid account type enum", async () => {
      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authAdminA)
        .send({
          accountCode: "9999",
          accountName: "Invalid Type Account",
          accountType: "NON_EXISTENT_TYPE",
          accountSubType: "General",
          normalBalance: "DEBIT",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Validation failed/i);
    });

    it("1.11 should seed 34 standard Chart of Accounts template idempotently", async () => {
      // Return empty array for existing accounts
      mockPrisma.account.findMany.mockResolvedValueOnce([]);
      mockPrisma.account.create.mockResolvedValue({});

      const res = await request(app)
        .post("/finance/ledger/accounts/seed-default")
        .set(authAdminA);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.total).toBe(34);
      expect(res.body.data.created).toBe(34);
      expect(res.body.data.existing).toBe(0);
      expect(STANDARD_COA_TEMPLATE.length).toBe(34);
    });

    it("1.12 should build and return full hierarchical account tree", async () => {
      mockPrisma.account.findMany.mockResolvedValueOnce([
        { id: "1", accountCode: "1000", accountName: "Current Assets", parentAccountId: null, accountType: "ASSET" },
        { id: "2", accountCode: "1020", accountName: "Bank Accounts", parentAccountId: "1", accountType: "ASSET" },
        { id: "3", accountCode: "1021", accountName: "HDFC Bank", parentAccountId: "2", accountType: "ASSET" },
      ]);

      const res = await request(app)
        .get("/finance/ledger/accounts/tree")
        .set(authAdminA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(1); // 1 root account
      expect(res.body.data[0].children.length).toBe(1); // 1 child
      expect(res.body.data[0].children[0].children.length).toBe(1); // 1 grandchild
    });
  });

  // =========================================================================
  // 2. FISCAL YEAR TESTS
  // =========================================================================
  describe("2. Fiscal Year Management", () => {
    it("2.1 should create a valid fiscal year successfully", async () => {
      mockPrisma.fiscalYear.findUnique.mockResolvedValueOnce(null); // No existing name
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce(null); // No overlapping FY
      mockPrisma.fiscalYear.create.mockResolvedValueOnce({
        id: "fy-2026-27",
        organizationId: orgA,
        name: "FY 2026-27",
        startDate: new Date("2026-04-01"),
        endDate: new Date("2027-03-31"),
        isClosed: false,
        closedAt: null,
      });

      const res = await request(app)
        .post("/finance/ledger/fiscal-years")
        .set(authAdminA)
        .send({
          name: "FY 2026-27",
          startDate: "2026-04-01",
          endDate: "2027-03-31",
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe("FY 2026-27");
    });

    it("2.2 should reject fiscal year with endDate <= startDate", async () => {
      const res = await request(app)
        .post("/finance/ledger/fiscal-years")
        .set(authAdminA)
        .send({
          name: "Invalid FY",
          startDate: "2026-04-01",
          endDate: "2026-03-31", // endDate before startDate!
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/startDate must be strictly before endDate/i);
      expect(mockPrisma.fiscalYear.create).not.toHaveBeenCalled();
    });

    it("2.3 should reject overlapping fiscal years for the same organization", async () => {
      mockPrisma.fiscalYear.findUnique.mockResolvedValueOnce(null);
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-existing",
        organizationId: orgA,
        name: "FY 2026-27",
        startDate: new Date("2026-04-01"),
        endDate: new Date("2027-03-31"),
      });

      const res = await request(app)
        .post("/finance/ledger/fiscal-years")
        .set(authAdminA)
        .send({
          name: "Conflicting FY",
          startDate: "2026-10-01", // Overlaps with 2026-04-01 to 2027-03-31
          endDate: "2027-09-30",
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/dates overlap with existing Fiscal Year/i);
      expect(mockPrisma.fiscalYear.create).not.toHaveBeenCalled();
    });

    it("2.4 should allow same fiscal year date range across different organizations", async () => {
      // In Org B, no overlapping fiscal year
      mockPrisma.fiscalYear.findUnique.mockResolvedValueOnce(null);
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce(null);
      mockPrisma.fiscalYear.create.mockResolvedValueOnce({
        id: "fy-orgB-2026",
        organizationId: orgB,
        name: "FY 2026-27",
        startDate: new Date("2026-04-01"),
        endDate: new Date("2027-03-31"),
        isClosed: false,
      });

      const res = await request(app)
        .post("/finance/ledger/fiscal-years")
        .set(authAdminB)
        .send({
          name: "FY 2026-27",
          startDate: "2026-04-01",
          endDate: "2027-03-31",
        });

      expect(res.status).toBe(201);
      expect(mockPrisma.fiscalYear.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ organizationId: orgB }),
        })
      );
    });

    it("2.5 should reject duplicate fiscal year name in the same organization", async () => {
      mockPrisma.fiscalYear.findUnique.mockResolvedValueOnce({
        id: "fy-existing",
        organizationId: orgA,
        name: "FY 2026-27",
      });

      const res = await request(app)
        .post("/finance/ledger/fiscal-years")
        .set(authAdminA)
        .send({
          name: "FY 2026-27",
          startDate: "2026-04-01",
          endDate: "2027-03-31",
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already exists in this organization/i);
    });

    it("2.6 should prevent closing an already closed fiscal year", async () => {
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-closed",
        organizationId: orgA,
        name: "FY 2024-25",
        isClosed: true,
        periods: [],
      });

      const res = await request(app)
        .patch("/finance/ledger/fiscal-years/fy-closed/close")
        .set(authAdminA);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Fiscal Year is already closed/i);
    });

    it("2.7 should reject closing a fiscal year if any accounting period remains open", async () => {
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-open-periods",
        organizationId: orgA,
        isClosed: false,
        periods: [
          { id: "p-1", status: AccountingPeriodStatus.CLOSED },
          { id: "p-2", status: AccountingPeriodStatus.OPEN }, // Open period!
        ],
      });

      const res = await request(app)
        .patch("/finance/ledger/fiscal-years/fy-open-periods/close")
        .set(authAdminA);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Cannot close Fiscal Year while 1 accounting period\(s\) remain OPEN/i);
    });
  });

  // =========================================================================
  // 3. ACCOUNTING PERIOD TESTS
  // =========================================================================
  describe("3. Accounting Period Management", () => {
    it("3.1 should generate 12 monthly periods idempotently for an Indian fiscal year (Apr–Mar)", async () => {
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-12m",
        organizationId: orgA,
        name: "FY 2026-27",
        startDate: new Date("2026-04-01T00:00:00.000Z"),
        endDate: new Date("2027-03-31T23:59:59.999Z"),
        isClosed: false,
        periods: [], // No existing periods
      });
      mockPrisma.accountingPeriod.create.mockResolvedValue({});

      const res = await request(app)
        .post("/finance/ledger/periods/generate")
        .set(authAdminA)
        .send({ fiscalYearId: "fy-12m" });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.length).toBe(12);
    });

    it("3.2 should return existing periods idempotently if already generated", async () => {
      const existingPeriods = Array.from({ length: 12 }, (_, i) => ({
        id: `p-exist-${i + 1}`,
        periodNumber: i + 1,
        name: `Period ${i + 1}`,
        status: AccountingPeriodStatus.OPEN,
      }));

      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-12m",
        organizationId: orgA,
        isClosed: false,
        periods: existingPeriods, // Already generated!
      });

      const res = await request(app)
        .post("/finance/ledger/periods/generate")
        .set(authAdminA)
        .send({ fiscalYearId: "fy-12m" });

      expect(res.status).toBe(201);
      expect(res.body.data.length).toBe(12);
      expect(mockPrisma.accountingPeriod.create).not.toHaveBeenCalled();
    });

    it("3.3 should reject creating period with dates falling outside fiscal year boundaries", async () => {
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-12m",
        organizationId: orgA,
        startDate: new Date("2026-04-01T00:00:00.000Z"),
        endDate: new Date("2027-03-31T23:59:59.999Z"),
        isClosed: false,
      });

      const res = await request(app)
        .post("/finance/ledger/periods")
        .set(authAdminA)
        .send({
          fiscalYearId: "fy-12m",
          periodNumber: 13,
          name: "Invalid Period",
          startDate: "2027-04-01", // Outside FY!
          endDate: "2027-04-30",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/must fall within Fiscal Year boundaries/i);
    });

    it("3.4 should reject overlapping periods within the same fiscal year", async () => {
      mockPrisma.fiscalYear.findFirst.mockResolvedValueOnce({
        id: "fy-12m",
        organizationId: orgA,
        startDate: new Date("2026-04-01T00:00:00.000Z"),
        endDate: new Date("2027-03-31T23:59:59.999Z"),
        isClosed: false,
      });
      mockPrisma.accountingPeriod.findUnique.mockResolvedValueOnce(null); // No duplicate periodNumber
      mockPrisma.accountingPeriod.findFirst.mockResolvedValueOnce({
        id: "p-existing",
        organizationId: orgA,
        startDate: new Date("2026-04-01"),
        endDate: new Date("2026-04-30"),
      });

      const res = await request(app)
        .post("/finance/ledger/periods")
        .set(authAdminA)
        .send({
          fiscalYearId: "fy-12m",
          periodNumber: 2,
          name: "Overlapping Period",
          startDate: "2026-04-15", // Overlaps with April!
          endDate: "2026-05-15",
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/dates overlap with existing period/i);
    });

    it("3.5 should successfully close an open period with proper permission", async () => {
      mockPrisma.accountingPeriod.findFirst.mockResolvedValueOnce({
        id: "p-1",
        organizationId: orgA,
        status: AccountingPeriodStatus.OPEN,
      });
      mockPrisma.accountingPeriod.update.mockResolvedValueOnce({
        id: "p-1",
        organizationId: orgA,
        status: AccountingPeriodStatus.CLOSED,
        closedAt: new Date(),
        closedByUserId: userAdminId,
      });

      const res = await request(app)
        .patch("/finance/ledger/periods/p-1/close")
        .set(authAdminA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe(AccountingPeriodStatus.CLOSED);
      expect(mockPrisma.accountingPeriod.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "p-1" },
          data: expect.objectContaining({
            status: AccountingPeriodStatus.CLOSED,
          }),
        })
      );
    });

    it("3.6 should successfully reopen a closed period with admin permission", async () => {
      mockPrisma.accountingPeriod.findFirst.mockResolvedValueOnce({
        id: "p-1",
        organizationId: orgA,
        status: AccountingPeriodStatus.CLOSED,
      });
      mockPrisma.accountingPeriod.update.mockResolvedValueOnce({
        id: "p-1",
        organizationId: orgA,
        status: AccountingPeriodStatus.OPEN,
        closedAt: null,
        closedById: null,
      });

      const res = await request(app)
        .patch("/finance/ledger/periods/p-1/reopen")
        .set(authAdminA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe(AccountingPeriodStatus.OPEN);
    });

    it("3.7 should prevent reopening a LOCKED accounting period", async () => {
      mockPrisma.accountingPeriod.findFirst.mockResolvedValueOnce({
        id: "p-locked",
        organizationId: orgA,
        status: AccountingPeriodStatus.LOCKED,
      });

      const res = await request(app)
        .patch("/finance/ledger/periods/p-locked/reopen")
        .set(authAdminA);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/LOCKED accounting periods cannot be reopened/i);
      expect(mockPrisma.accountingPeriod.update).not.toHaveBeenCalled();
    });

    it("3.8 should reject closing an already closed period", async () => {
      mockPrisma.accountingPeriod.findFirst.mockResolvedValueOnce({
        id: "p-closed",
        organizationId: orgA,
        status: AccountingPeriodStatus.CLOSED,
      });

      const res = await request(app)
        .patch("/finance/ledger/periods/p-closed/close")
        .set(authAdminA);

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Period is already CLOSED/i);
    });

    it("3.9 should prevent cross-tenant period manipulation (returns 404)", async () => {
      mockPrisma.accountingPeriod.findFirst.mockResolvedValueOnce(null); // Scoped to orgA, not found

      const res = await request(app)
        .patch("/finance/ledger/periods/p-orgB-1/close")
        .set(authAdminA);

      expect(res.status).toBe(404);
      expect(mockPrisma.accountingPeriod.update).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 4. GENERAL LEDGER SETTINGS TESTS
  // =========================================================================
  describe("4. General Ledger Tenant Settings", () => {
    it("4.1 should initialize and return default settings for new organization", async () => {
      // First call findUnique returns null, triggers create
      mockPrisma.generalLedgerSetting.findUnique.mockResolvedValueOnce(null);
      mockPrisma.generalLedgerSetting.create.mockResolvedValueOnce({
        id: "gl-set-1",
        organizationId: orgA,
        baseCurrency: "INR",
        fiscalYearStartMonth: 4,
        allowBackdatedEntries: false,
        backdateMaxDays: 0,
        requireMakerChecker: true,
        makerCheckerThreshold: 50000,
        revenueRecognitionPolicy: RevenueRecognitionPolicy.RECOGNIZE_ON_FULFILLMENT,
        gstOnAdvancesEnabled: true,
        allowDirectPostingToControlAccounts: false,
      });

      const res = await request(app)
        .get("/finance/ledger/settings")
        .set(authAdminA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.baseCurrency).toBe("INR");
      expect(res.body.data.fiscalYearStartMonth).toBe(4);
      expect(res.body.data.revenueRecognitionPolicy).toBe(RevenueRecognitionPolicy.RECOGNIZE_ON_FULFILLMENT);
      expect(res.body.data.gstOnAdvancesEnabled).toBe(true);
    });

    it("4.2 should update ledger settings with valid parameters", async () => {
      mockPrisma.generalLedgerSetting.findUnique.mockResolvedValueOnce({
        id: "gl-set-1",
        organizationId: orgA,
        baseCurrency: "INR",
      });
      mockPrisma.generalLedgerSetting.update.mockResolvedValueOnce({
        id: "gl-set-1",
        organizationId: orgA,
        baseCurrency: "USD",
        fiscalYearStartMonth: 1,
        makerCheckerThreshold: 100000,
      });

      const res = await request(app)
        .patch("/finance/ledger/settings")
        .set(authAdminA)
        .send({
          baseCurrency: "USD",
          fiscalYearStartMonth: 1,
          makerCheckerThreshold: 100000,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.baseCurrency).toBe("USD");
      expect(res.body.data.fiscalYearStartMonth).toBe(1);
    });

    it("4.3 should reject invalid base currency (must be 3 letters)", async () => {
      const res = await request(app)
        .patch("/finance/ledger/settings")
        .set(authAdminA)
        .send({
          baseCurrency: "INVALID",
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Validation failed/i);
    });

    it("4.4 should reject invalid fiscal year start month (< 1 or > 12)", async () => {
      const res = await request(app)
        .patch("/finance/ledger/settings")
        .set(authAdminA)
        .send({
          fiscalYearStartMonth: 13,
        });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/Validation failed/i);
    });

    it("4.5 should ensure settings are strictly isolated between tenants", async () => {
      mockPrisma.generalLedgerSetting.findUnique.mockResolvedValueOnce({
        id: "gl-set-orgB",
        organizationId: orgB,
        baseCurrency: "EUR",
        fiscalYearStartMonth: 1,
      });

      const res = await request(app)
        .get("/finance/ledger/settings")
        .set(authAdminB);

      expect(res.status).toBe(200);
      expect(mockPrisma.generalLedgerSetting.findUnique).toHaveBeenCalledWith({
        where: { organizationId: orgB },
      });
      expect(res.body.data.baseCurrency).toBe("EUR");
    });
  });

  // =========================================================================
  // 5. RBAC & SECURITY PERMISSION GUARDS
  // =========================================================================
  describe("5. RBAC & Security Permission Enforcement", () => {
    it("5.1 should reject unauthenticated requests to ledger endpoints (401)", async () => {
      const res = await request(app).get("/finance/ledger/accounts");
      expect(res.status).toBe(401);
    });

    it("5.2 should reject requests without organization context (401/403)", async () => {
      const tokenNoOrg = signAccessToken({ userId: "user-no-org", role: "ADMIN", organizationId: null });
      const res = await request(app)
        .get("/finance/ledger/accounts")
        .set({ Authorization: `Bearer ${tokenNoOrg}` });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/requires an organisation context/i);
    });

    it("5.3 should block GET /accounts when user lacks ledger.accounts.view permission", async () => {
      const res = await request(app)
        .get("/finance/ledger/accounts")
        .set(authStaffA);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Permission denied/i);
    });

    it("5.4 should block POST /accounts when user lacks ledger.accounts.create permission", async () => {
      const res = await request(app)
        .post("/finance/ledger/accounts")
        .set(authStaffA)
        .send({
          accountCode: "1099",
          accountName: "Test Account",
          accountType: "ASSET",
          accountSubType: "General",
          normalBalance: "DEBIT",
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Permission denied/i);
    });

    it("5.5 should block POST /fiscal-years when user lacks ledger.periods.create permission", async () => {
      const res = await request(app)
        .post("/finance/ledger/fiscal-years")
        .set(authStaffA)
        .send({
          name: "FY 2026-27",
          startDate: "2026-04-01",
          endDate: "2027-03-31",
        });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Permission denied/i);
    });

    it("5.6 should block PATCH /periods/:id/close when user lacks ledger.periods.close permission", async () => {
      const res = await request(app)
        .patch("/finance/ledger/periods/p-1/close")
        .set(authStaffA);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Permission denied/i);
    });

    it("5.7 should block PATCH /periods/:id/reopen when user lacks ledger.periods.reopen permission", async () => {
      const res = await request(app)
        .patch("/finance/ledger/periods/p-1/reopen")
        .set(authStaffA);

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Permission denied/i);
    });

    it("5.8 should block PATCH /settings when user lacks ledger.settings.update permission", async () => {
      const res = await request(app)
        .patch("/finance/ledger/settings")
        .set(authStaffA)
        .send({ baseCurrency: "USD" });

      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Permission denied/i);
    });

    it("5.9 should allow user with proper permission to perform operations", async () => {
      mockGetCachedPermissions.mockResolvedValueOnce([PERMISSIONS.LEDGER_ACCOUNTS_VIEW]);
      mockPrisma.account.findMany.mockResolvedValueOnce([]);
      mockPrisma.account.count.mockResolvedValueOnce(0);

      const res = await request(app)
        .get("/finance/ledger/accounts")
        .set(authStaffA);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  // =========================================================================
  // 6. SERVICE LOGIC & EDGE CASES
  // =========================================================================
  describe("6. Direct Service Logic & Edge Cases", () => {
    it("6.1 validateNormalBalance enforces matching for standard and contra accounts", () => {
      // Standard ASSET is DEBIT
      expect(() => validateNormalBalance(AccountType.ASSET, "CurrentAsset", NormalBalance.DEBIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.ASSET, "CurrentAsset", NormalBalance.CREDIT)).toThrow(/Invalid normal balance/i);

      // Contra ASSET (Accumulated Depreciation) is CREDIT
      expect(() => validateNormalBalance(AccountType.ASSET, "ContraAsset", NormalBalance.CREDIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.ASSET, "ContraAsset", NormalBalance.DEBIT)).toThrow(/Invalid normal balance/i);

      // Standard LIABILITY is CREDIT
      expect(() => validateNormalBalance(AccountType.LIABILITY, "CurrentLiability", NormalBalance.CREDIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.LIABILITY, "CurrentLiability", NormalBalance.DEBIT)).toThrow(/Invalid normal balance/i);

      // Standard EQUITY is CREDIT
      expect(() => validateNormalBalance(AccountType.EQUITY, "Equity", NormalBalance.CREDIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.EQUITY, "Equity", NormalBalance.DEBIT)).toThrow(/Invalid normal balance/i);

      // Standard REVENUE is CREDIT
      expect(() => validateNormalBalance(AccountType.REVENUE, "OperatingRevenue", NormalBalance.CREDIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.REVENUE, "OperatingRevenue", NormalBalance.DEBIT)).toThrow(/Invalid normal balance/i);

      // Contra REVENUE (Sales Returns & Discounts) is DEBIT
      expect(() => validateNormalBalance(AccountType.REVENUE, "ContraRevenue", NormalBalance.DEBIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.REVENUE, "ContraRevenue", NormalBalance.CREDIT)).toThrow(/Invalid normal balance/i);

      // Standard EXPENSE is DEBIT
      expect(() => validateNormalBalance(AccountType.EXPENSE, "OperatingExpense", NormalBalance.DEBIT)).not.toThrow();
      expect(() => validateNormalBalance(AccountType.EXPENSE, "OperatingExpense", NormalBalance.CREDIT)).toThrow(/Invalid normal balance/i);
    });

    it("6.2 FiscalYearService rejects fiscal year where startDate equals endDate", async () => {
      await expect(
        FiscalYearService.createFiscalYear(orgA, {
          name: "Same Day FY",
          startDate: "2026-04-01",
          endDate: "2026-04-01",
        })
      ).rejects.toThrow(/strictly before endDate/i);
    });

    it("6.3 LedgerSettingService creates default settings with RECOGNIZE_ON_FULFILLMENT and GST on advances", async () => {
      mockPrisma.generalLedgerSetting.findUnique.mockResolvedValueOnce(null);
      mockPrisma.generalLedgerSetting.create.mockResolvedValueOnce({
        id: "gl-set-def",
        organizationId: orgA,
        baseCurrency: "INR",
        fiscalYearStartMonth: 4,
        revenueRecognitionPolicy: RevenueRecognitionPolicy.RECOGNIZE_ON_FULFILLMENT,
        gstOnAdvancesEnabled: true,
      });

      const settings = await LedgerSettingService.getSettings(orgA);
      expect(settings.baseCurrency).toBe("INR");
      expect(settings.fiscalYearStartMonth).toBe(4);
      expect(settings.revenueRecognitionPolicy).toBe(RevenueRecognitionPolicy.RECOGNIZE_ON_FULFILLMENT);
      expect(settings.gstOnAdvancesEnabled).toBe(true);
    });
  });
});
