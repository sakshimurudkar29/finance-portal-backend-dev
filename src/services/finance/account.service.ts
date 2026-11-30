import { Account, AccountType, NormalBalance, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { recordLedgerAudit } from "./ledgerAudit.service";

export interface StandardAccountDef {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  accountSubType: string;
  normalBalance: NormalBalance;
  isSystemAccount: boolean;
  description: string;
}

/**
 * The standard 34-account Chart of Accounts master template
 * defined in Stage 9A General Ledger Blueprint.
 */
export const STANDARD_COA_TEMPLATE: ReadonlyArray<StandardAccountDef> = [
  // Assets (1000–1999)
  { accountCode: "1010", accountName: "Cash on Hand", accountType: AccountType.ASSET, accountSubType: "CashAndCashEquivalents", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Physical petty cash funds" },
  { accountCode: "1020", accountName: "Operating Bank Account", accountType: AccountType.ASSET, accountSubType: "CashAndCashEquivalents", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Primary business bank account" },
  { accountCode: "1030", accountName: "Undeposited / Gateway Clearing", accountType: AccountType.ASSET, accountSubType: "CashAndCashEquivalents", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Funds held by Razorpay awaiting bank payout" },
  { accountCode: "1100", accountName: "Accounts Receivable (A/R)", accountType: AccountType.ASSET, accountSubType: "AccountsReceivable", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Legitimate customer receivables from invoices" },
  { accountCode: "1200", accountName: "Prepaid Expenses", accountType: AccountType.ASSET, accountSubType: "OtherCurrentAssets", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Prepayments for software, rent, insurance" },
  { accountCode: "1310", accountName: "Input CGST Receivable (ITC)", accountType: AccountType.ASSET, accountSubType: "TaxAsset", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Central GST input credit from vendor bills" },
  { accountCode: "1320", accountName: "Input SGST Receivable (ITC)", accountType: AccountType.ASSET, accountSubType: "TaxAsset", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "State GST input credit from vendor bills" },
  { accountCode: "1330", accountName: "Input IGST Receivable (ITC)", accountType: AccountType.ASSET, accountSubType: "TaxAsset", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Integrated GST input credit from inter-state bills" },
  { accountCode: "1500", accountName: "Office Equipment & Computers", accountType: AccountType.ASSET, accountSubType: "FixedAssets", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Capitalized hardware assets" },
  { accountCode: "1590", accountName: "Accumulated Depreciation", accountType: AccountType.ASSET, accountSubType: "ContraAsset", normalBalance: NormalBalance.CREDIT, isSystemAccount: false, description: "Cumulative fixed asset depreciation (contra-asset)" },

  // Liabilities (2000–2999)
  { accountCode: "2000", accountName: "Accounts Payable (A/P)", accountType: AccountType.LIABILITY, accountSubType: "AccountsPayable", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Outstanding liabilities to vendors" },
  { accountCode: "2050", accountName: "Employee Reimbursements Payable", accountType: AccountType.LIABILITY, accountSubType: "AccountsPayable", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Approved unpaid employee claims" },
  { accountCode: "2100", accountName: "Net Salaries Payable", accountType: AccountType.LIABILITY, accountSubType: "PayrollLiabilities", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Net wages payable to staff" },
  { accountCode: "2110", accountName: "Customer Advances Liability", accountType: AccountType.LIABILITY, accountSubType: "CustomerLiabilities", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Unearned cash received before invoice issuance" },
  { accountCode: "2150", accountName: "Customer Refund Payable", accountType: AccountType.LIABILITY, accountSubType: "CustomerLiabilities", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Approved refunds pending bank disbursement" },
  { accountCode: "2210", accountName: "Output CGST Payable", accountType: AccountType.LIABILITY, accountSubType: "TaxPayable", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Central GST liability on intra-state sales" },
  { accountCode: "2220", accountName: "Output SGST Payable", accountType: AccountType.LIABILITY, accountSubType: "TaxPayable", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "State GST liability on intra-state sales" },
  { accountCode: "2230", accountName: "Output IGST Payable", accountType: AccountType.LIABILITY, accountSubType: "TaxPayable", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Integrated GST liability on inter-state sales" },
  { accountCode: "2250", accountName: "Employee TDS / Tax Withheld", accountType: AccountType.LIABILITY, accountSubType: "TaxPayable", normalBalance: NormalBalance.CREDIT, isSystemAccount: false, description: "Income tax deducted at source from salaries" },
  { accountCode: "2300", accountName: "Deferred / Unearned Revenue", accountType: AccountType.LIABILITY, accountSubType: "DeferredRevenue", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Billed revenue for services not yet delivered" },

  // Equity (3000–3999)
  { accountCode: "3000", accountName: "Share Capital / Owner's Capital", accountType: AccountType.EQUITY, accountSubType: "Equity", normalBalance: NormalBalance.CREDIT, isSystemAccount: false, description: "Contributed equity capital" },
  { accountCode: "3100", accountName: "Retained Earnings", accountType: AccountType.EQUITY, accountSubType: "RetainedEarnings", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Cumulative historical profits / losses" },
  { accountCode: "3900", accountName: "Opening Balance Equity", accountType: AccountType.EQUITY, accountSubType: "Equity", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Balancing account for verified cutover entries" },
  { accountCode: "3999", accountName: "Unreconciled Opening Suspense", accountType: AccountType.EQUITY, accountSubType: "Suspense", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Audit suspense account for unverified variances" },

  // Revenue (4000–4999)
  { accountCode: "4000", accountName: "General Service Revenue", accountType: AccountType.REVENUE, accountSubType: "OperatingRevenue", normalBalance: NormalBalance.CREDIT, isSystemAccount: true, description: "Earned revenue upon service satisfaction" },
  { accountCode: "4100", accountName: "Consulting Income", accountType: AccountType.REVENUE, accountSubType: "OperatingRevenue", normalBalance: NormalBalance.CREDIT, isSystemAccount: false, description: "Professional advisory fees" },
  { accountCode: "4900", accountName: "Trade Discounts Granted", accountType: AccountType.REVENUE, accountSubType: "ContraRevenue", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Contractual price discounts (contra-revenue)" },
  { accountCode: "4950", accountName: "Sales Returns & Allowances", accountType: AccountType.REVENUE, accountSubType: "ContraRevenue", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Reductions from credit notes & refunds (contra-revenue)" },

  // Expense (5000–6999)
  { accountCode: "5000", accountName: "Cost of Goods Sold (COGS)", accountType: AccountType.EXPENSE, accountSubType: "CostOfGoodsSold", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Direct delivery / production costs" },
  { accountCode: "6010", accountName: "Salaries & Wages Expense", accountType: AccountType.EXPENSE, accountSubType: "PayrollExpense", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Gross employee salary expense" },
  { accountCode: "6100", accountName: "Travel & Conveyance", accountType: AccountType.EXPENSE, accountSubType: "OperatingExpense", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Staff travel reimbursement expenses" },
  { accountCode: "6200", accountName: "Office Supplies & Utilities", accountType: AccountType.EXPENSE, accountSubType: "OperatingExpense", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Electricity, internet, office consumables" },
  { accountCode: "6300", accountName: "Marketing & Advertising", accountType: AccountType.EXPENSE, accountSubType: "OperatingExpense", normalBalance: NormalBalance.DEBIT, isSystemAccount: false, description: "Lead generation and advertising" },
  { accountCode: "6900", accountName: "Payment Gateway Fees", accountType: AccountType.EXPENSE, accountSubType: "OperatingExpense", normalBalance: NormalBalance.DEBIT, isSystemAccount: true, description: "Razorpay processing fees and gateway costs" },
];

export interface CreateAccountInput {
  accountCode: string;
  accountName: string;
  accountType: AccountType;
  accountSubType: string;
  parentAccountId?: string | null;
  normalBalance: NormalBalance;
  description?: string | null;
}

export interface UpdateAccountInput {
  accountName?: string;
  accountSubType?: string;
  parentAccountId?: string | null;
  normalBalance?: NormalBalance;
  description?: string | null;
}

export interface AccountFilter {
  accountType?: AccountType;
  isActive?: boolean;
  search?: string;
  skip?: number;
  take?: number;
}

/**
 * Validates that normalBalance matches canonical accounting polarity rules.
 */
export function validateNormalBalance(
  accountType: AccountType,
  accountSubType: string | undefined | null,
  normalBalance: NormalBalance
): void {
  const sub = accountSubType || "";
  const isContra =
    sub.toLowerCase().includes("contra") ||
    sub === "ContraAsset" ||
    sub === "ContraRevenue";

  if (accountType === AccountType.ASSET || accountType === AccountType.EXPENSE) {
    const expected = isContra ? NormalBalance.CREDIT : NormalBalance.DEBIT;
    if (normalBalance !== expected) {
      throw AppError.badRequest(
        `Invalid normal balance for ${accountType} (${accountSubType}). Expected ${expected}, got ${normalBalance}.`
      );
    }
  } else {
    // LIABILITY, EQUITY, REVENUE
    const expected = isContra ? NormalBalance.DEBIT : NormalBalance.CREDIT;
    if (normalBalance !== expected) {
      throw AppError.badRequest(
        `Invalid normal balance for ${accountType} (${accountSubType}). Expected ${expected}, got ${normalBalance}.`
      );
    }
  }
}

/**
 * Recursively checks whether targetParentId is a descendant of accountId to prevent circular loops.
 */
async function assertNoCircularHierarchy(
  organizationId: string,
  accountId: string,
  targetParentId: string | null | undefined
): Promise<void> {
  if (!targetParentId) return;

  if (accountId === targetParentId) {
    throw AppError.badRequest("An account cannot be its own parent.");
  }

  let currentId: string | null = targetParentId;
  const visited = new Set<string>([accountId]);

  while (currentId) {
    if (visited.has(currentId)) {
      throw AppError.badRequest("Circular account hierarchy detected.");
    }
    visited.add(currentId);

    const parent: { parentAccountId: string | null } | null = await prisma.account.findFirst({
      where: { id: currentId, organizationId },
      select: { parentAccountId: true },
    });

    currentId = parent?.parentAccountId || null;
  }
}

export class AccountService {
  /**
   * Seeds the 34 standard accounts for an organization.
   * Completely idempotent: existing account codes are skipped.
   */
  static async seedDefaultChartOfAccounts(
    organizationId: string,
    actorUserId?: string
  ): Promise<{ created: number; existing: number }> {
    const existingAccounts = await prisma.account.findMany({
      where: { organizationId },
      select: { accountCode: true },
    });

    const existingCodes = new Set(existingAccounts.map((a) => a.accountCode));
    let createdCount = 0;

    for (const def of STANDARD_COA_TEMPLATE) {
      if (!existingCodes.has(def.accountCode)) {
        await prisma.account.create({
          data: {
            organizationId,
            accountCode: def.accountCode,
            accountName: def.accountName,
            accountType: def.accountType,
            accountSubType: def.accountSubType,
            normalBalance: def.normalBalance,
            isSystemAccount: def.isSystemAccount,
            description: def.description,
            isActive: true,
          },
        });
        createdCount++;
      }
    }

    if (createdCount > 0) {
      await recordLedgerAudit({
        organizationId,
        actorId: actorUserId,
        action: "ACCOUNT_CREATED",
        entityType: "Account",
        entityId: "COA-SEED",
        metadata: {
          action: "DEFAULT_COA_SEEDED",
          accountsCreated: createdCount,
        },
      });
    }

    return {
      total: STANDARD_COA_TEMPLATE.length,
      created: createdCount,
      existing: existingCodes.size,
    };
  }

  static async getAccounts(
    organizationId: string,
    filter?: AccountFilter
  ): Promise<{ accounts: Account[]; total: number }> {
    const where: Prisma.AccountWhereInput = { organizationId };

    if (filter?.accountType) {
      where.accountType = filter.accountType;
    }
    if (filter?.isActive !== undefined) {
      where.isActive = filter.isActive;
    }
    if (filter?.search) {
      where.OR = [
        { accountCode: { contains: filter.search, mode: "insensitive" } },
        { accountName: { contains: filter.search, mode: "insensitive" } },
      ];
    }

    const [accounts, total] = await Promise.all([
      prisma.account.findMany({
        where,
        orderBy: [{ accountCode: "asc" }],
        skip: filter?.skip,
        take: filter?.take,
        include: {
          parentAccount: {
            select: { id: true, accountCode: true, accountName: true },
          },
        },
      }),
      prisma.account.count({ where }),
    ]);

    return { accounts, total };
  }

  static async getAccountById(organizationId: string, id: string): Promise<Account> {
    const account = await prisma.account.findFirst({
      where: { id, organizationId },
      include: {
        parentAccount: true,
        childAccounts: true,
      },
    });

    if (!account) {
      throw AppError.notFound("Account not found.");
    }

    return account;
  }

  static async getAccountTree(organizationId: string): Promise<any[]> {
    const allAccounts = await prisma.account.findMany({
      where: { organizationId },
      orderBy: [{ accountCode: "asc" }],
    });

    const accountMap = new Map<string, any>();
    allAccounts.forEach((acc) => {
      accountMap.set(acc.id, { ...acc, children: [] });
    });

    const rootNodes: any[] = [];
    allAccounts.forEach((acc) => {
      const node = accountMap.get(acc.id);
      if (acc.parentAccountId && accountMap.has(acc.parentAccountId)) {
        accountMap.get(acc.parentAccountId).children.push(node);
      } else {
        rootNodes.push(node);
      }
    });

    return rootNodes;
  }

  static async createAccount(
    organizationId: string,
    input: CreateAccountInput,
    actorUserId?: string
  ): Promise<Account> {
    // 1. Validate normal balance
    validateNormalBalance(input.accountType, input.accountSubType, input.normalBalance);

    // 2. Validate accountCode uniqueness in organization
    const existing = await prisma.account.findUnique({
      where: {
        organizationId_accountCode: {
          organizationId,
          accountCode: input.accountCode.trim(),
        },
      },
    });

    if (existing) {
      throw AppError.conflict(
        `Account code '${input.accountCode}' already exists in this organization.`
      );
    }

    // 3. Validate parent account belongs to same organization
    if (input.parentAccountId) {
      const parent = await prisma.account.findFirst({
        where: { id: input.parentAccountId, organizationId },
      });
      if (!parent) {
        throw AppError.badRequest(
          "Parent account does not exist or belongs to another organization."
        );
      }
    }

    // 4. Create account
    const account = await prisma.account.create({
      data: {
        organizationId,
        accountCode: input.accountCode.trim(),
        accountName: input.accountName.trim(),
        accountType: input.accountType,
        accountSubType: input.accountSubType.trim(),
        parentAccountId: input.parentAccountId || null,
        normalBalance: input.normalBalance,
        description: input.description || null,
        isSystemAccount: false,
        isActive: true,
      },
    });

    // 5. Audit
    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "ACCOUNT_CREATED",
      entityType: "Account",
      entityId: account.id,
      metadata: {
        accountCode: account.accountCode,
        accountName: account.accountName,
        accountType: account.accountType,
      },
    });

    return account;
  }

  static async updateAccount(
    organizationId: string,
    id: string,
    input: UpdateAccountInput,
    actorUserId?: string
  ): Promise<Account> {
    const account = await prisma.account.findFirst({
      where: { id, organizationId },
    });

    if (!account) {
      throw AppError.notFound("Account not found.");
    }

    // Circular hierarchy prevention
    if (input.parentAccountId !== undefined) {
      if (input.parentAccountId) {
        const parent = await prisma.account.findFirst({
          where: { id: input.parentAccountId, organizationId },
        });
        if (!parent) {
          throw AppError.badRequest(
            "Parent account does not exist or belongs to another organization."
          );
        }
      }
      await assertNoCircularHierarchy(organizationId, id, input.parentAccountId);
    }

    // Validate normal balance if subtype or balance changed
    const subType = input.accountSubType || account.accountSubType;
    const normBal = input.normalBalance || account.normalBalance;
    validateNormalBalance(account.accountType, subType, normBal);

    const updated = await prisma.account.update({
      where: { id },
      data: {
        accountName: input.accountName ? input.accountName.trim() : undefined,
        accountSubType: input.accountSubType ? input.accountSubType.trim() : undefined,
        parentAccountId: input.parentAccountId !== undefined ? input.parentAccountId : undefined,
        normalBalance: input.normalBalance,
        description: input.description !== undefined ? input.description : undefined,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "ACCOUNT_UPDATED",
      entityType: "Account",
      entityId: id,
      metadata: {
        previousName: account.accountName,
        updatedName: updated.accountName,
      },
    });

    return updated;
  }

  static async setAccountStatus(
    organizationId: string,
    id: string,
    isActive: boolean,
    actorUserId?: string
  ): Promise<Account> {
    const account = await prisma.account.findFirst({
      where: { id, organizationId },
    });

    if (!account) {
      throw AppError.notFound("Account not found.");
    }

    if (account.isSystemAccount && !isActive) {
      throw AppError.badRequest("System accounts cannot be deactivated.");
    }

    const updated = await prisma.account.update({
      where: { id },
      data: { isActive },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "ACCOUNT_STATUS_CHANGED",
      entityType: "Account",
      entityId: id,
      metadata: {
        accountCode: account.accountCode,
        isActive,
      },
    });

    return updated;
  }

  static async deleteAccount(
    organizationId: string,
    id: string,
    actorUserId?: string
  ): Promise<void> {
    const account = await prisma.account.findFirst({
      where: { id, organizationId },
      include: { childAccounts: true },
    });

    if (!account) {
      throw AppError.notFound("Account not found.");
    }

    if (account.isSystemAccount) {
      throw AppError.badRequest("System accounts are permanent and cannot be deleted.");
    }

    if (account.childAccounts.length > 0) {
      throw AppError.badRequest(
        "Cannot delete an account that has child sub-accounts. Please reassign or delete child accounts first."
      );
    }

    await prisma.account.delete({ where: { id } });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "ACCOUNT_UPDATED",
      entityType: "Account",
      entityId: id,
      metadata: {
        deletedAccountCode: account.accountCode,
        deletedAccountName: account.accountName,
      },
    });
  }
}
