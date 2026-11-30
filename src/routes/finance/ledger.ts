import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { AccountType, NormalBalance, RevenueRecognitionPolicy } from "@prisma/client";
import { AccountService } from "../../services/finance/account.service";
import { FiscalYearService } from "../../services/finance/fiscalYear.service";
import { AccountingPeriodService } from "../../services/finance/accountingPeriod.service";
import { LedgerSettingService } from "../../services/finance/ledgerSetting.service";
import { requirePermission } from "../../middleware/requirePermission";
import { PERMISSIONS } from "../../shared/constants/permissions";
import { AppError } from "../../shared/error";

export const ledgerRouter = Router();

// ============================================================================
// 1. CHART OF ACCOUNTS ENDPOINTS
// ============================================================================

const createAccountSchema = z.object({
  accountCode: z.string().min(1, "Account code is required"),
  accountName: z.string().min(1, "Account name is required"),
  accountType: z.nativeEnum(AccountType),
  accountSubType: z.string().min(1, "Account sub-type is required"),
  parentAccountId: z.string().optional().nullable(),
  normalBalance: z.nativeEnum(NormalBalance),
  description: z.string().optional().nullable(),
});

const updateAccountSchema = z.object({
  accountName: z.string().min(1).optional(),
  accountSubType: z.string().min(1).optional(),
  parentAccountId: z.string().optional().nullable(),
  normalBalance: z.nativeEnum(NormalBalance).optional(),
  description: z.string().optional().nullable(),
});

const setAccountStatusSchema = z.object({
  isActive: z.boolean(),
});

// GET /finance/ledger/accounts
ledgerRouter.get(
  "/accounts",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const { type, isActive, search, skip, take } = req.query;

      const result = await AccountService.getAccounts(orgId, {
        accountType: type ? (type as AccountType) : undefined,
        isActive: isActive !== undefined ? isActive === "true" : undefined,
        search: search as string | undefined,
        skip: skip ? parseInt(skip as string, 10) : undefined,
        take: take ? parseInt(take as string, 10) : undefined,
      });

      res.json({
        success: true,
        data: result.accounts,
        total: result.total,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /finance/ledger/accounts/tree
ledgerRouter.get(
  "/accounts/tree",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const tree = await AccountService.getAccountTree(orgId);
      res.json({ success: true, data: tree });
    } catch (err) {
      next(err);
    }
  }
);

// POST /finance/ledger/accounts/seed-default
ledgerRouter.post(
  "/accounts/seed-default",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const result = await AccountService.seedDefaultChartOfAccounts(orgId, req.user?.userId);
      res.status(201).json({
        success: true,
        message: `Chart of Accounts initialized: ${result.created} created, ${result.existing} already existed.`,
        data: result,
      });
    } catch (err) {
      next(err);
    }
  }
);

// GET /finance/ledger/accounts/:id
ledgerRouter.get(
  "/accounts/:id",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const account = await AccountService.getAccountById(orgId, req.params.id);
      res.json({ success: true, data: account });
    } catch (err) {
      next(err);
    }
  }
);

// POST /finance/ledger/accounts
ledgerRouter.post(
  "/accounts",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_CREATE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = createAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const account = await AccountService.createAccount(orgId, parsed.data, req.user?.userId);
      res.status(201).json({ success: true, data: account });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /finance/ledger/accounts/:id
ledgerRouter.patch(
  "/accounts/:id",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_UPDATE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = updateAccountSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const account = await AccountService.updateAccount(orgId, req.params.id, parsed.data, req.user?.userId);
      res.json({ success: true, data: account });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /finance/ledger/accounts/:id/status
ledgerRouter.patch(
  "/accounts/:id/status",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = setAccountStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const account = await AccountService.setAccountStatus(
        orgId,
        req.params.id,
        parsed.data.isActive,
        req.user?.userId
      );
      res.json({ success: true, data: account });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /finance/ledger/accounts/:id
ledgerRouter.delete(
  "/accounts/:id",
  requirePermission(PERMISSIONS.LEDGER_ACCOUNTS_MANAGE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      await AccountService.deleteAccount(orgId, req.params.id, req.user?.userId);
      res.json({ success: true, message: "Account deleted successfully." });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 2. FISCAL YEAR ENDPOINTS
// ============================================================================

const createFiscalYearSchema = z.object({
  name: z.string().min(1, "Name is required"),
  startDate: z.string().min(1, "startDate is required"),
  endDate: z.string().min(1, "endDate is required"),
});

// GET /finance/ledger/fiscal-years
ledgerRouter.get(
  "/fiscal-years",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const fiscalYears = await FiscalYearService.getFiscalYears(orgId);
      res.json({ success: true, data: fiscalYears });
    } catch (err) {
      next(err);
    }
  }
);

// GET /finance/ledger/fiscal-years/:id
ledgerRouter.get(
  "/fiscal-years/:id",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const fy = await FiscalYearService.getFiscalYearById(orgId, req.params.id);
      res.json({ success: true, data: fy });
    } catch (err) {
      next(err);
    }
  }
);

// POST /finance/ledger/fiscal-years
ledgerRouter.post(
  "/fiscal-years",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_CREATE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = createFiscalYearSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const fy = await FiscalYearService.createFiscalYear(orgId, parsed.data, req.user?.userId);
      res.status(201).json({ success: true, data: fy });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /finance/ledger/fiscal-years/:id/close
ledgerRouter.patch(
  "/fiscal-years/:id/close",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_CLOSE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const fy = await FiscalYearService.closeFiscalYear(orgId, req.params.id, req.user?.userId);
      res.json({ success: true, data: fy });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. ACCOUNTING PERIOD ENDPOINTS
// ============================================================================

const createPeriodSchema = z.object({
  fiscalYearId: z.string().min(1),
  periodNumber: z.number().int().positive(),
  name: z.string().min(1),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
});

const generatePeriodsSchema = z.object({
  fiscalYearId: z.string().min(1, "fiscalYearId is required"),
});

// GET /finance/ledger/periods
ledgerRouter.get(
  "/periods",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const { fiscalYearId } = req.query;
      const periods = await AccountingPeriodService.getPeriods(orgId, fiscalYearId as string | undefined);
      res.json({ success: true, data: periods });
    } catch (err) {
      next(err);
    }
  }
);

// GET /finance/ledger/periods/:id
ledgerRouter.get(
  "/periods/:id",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const period = await AccountingPeriodService.getPeriodById(orgId, req.params.id);
      res.json({ success: true, data: period });
    } catch (err) {
      next(err);
    }
  }
);

// POST /finance/ledger/periods/generate
ledgerRouter.post(
  "/periods/generate",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_CREATE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = generatePeriodsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const result = await AccountingPeriodService.generatePeriodsForFiscalYear(
        orgId,
        parsed.data.fiscalYearId,
        req.user?.userId
      );
      res.status(201).json({
        success: true,
        message: `Generated ${result.count} periods for fiscal year.`,
        data: result.periods,
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /finance/ledger/periods
ledgerRouter.post(
  "/periods",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_CREATE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = createPeriodSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const period = await AccountingPeriodService.createPeriod(orgId, parsed.data, req.user?.userId);
      res.status(201).json({ success: true, data: period });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /finance/ledger/periods/:id/close
ledgerRouter.patch(
  "/periods/:id/close",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_CLOSE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const period = await AccountingPeriodService.closePeriod(orgId, req.params.id, req.user?.userId);
      res.json({ success: true, data: period });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /finance/ledger/periods/:id/reopen
ledgerRouter.patch(
  "/periods/:id/reopen",
  requirePermission(PERMISSIONS.LEDGER_PERIODS_REOPEN),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const period = await AccountingPeriodService.reopenPeriod(orgId, req.params.id, req.user?.userId);
      res.json({ success: true, data: period });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 4. GENERAL LEDGER SETTINGS ENDPOINTS
// ============================================================================

const updateSettingsSchema = z.object({
  baseCurrency: z.string().length(3).optional(),
  fiscalYearStartMonth: z.number().int().min(1).max(12).optional(),
  revenueRecognitionPolicy: z.nativeEnum(RevenueRecognitionPolicy).optional(),
  gstOnAdvancesEnabled: z.boolean().optional(),
  autoPostInvoices: z.boolean().optional(),
  autoPostPayments: z.boolean().optional(),
  autoPostExpenses: z.boolean().optional(),
  requireMakerChecker: z.boolean().optional(),
  makerCheckerThreshold: z.union([z.number(), z.string()]).optional().nullable(),
});

// GET /finance/ledger/settings
ledgerRouter.get(
  "/settings",
  requirePermission(PERMISSIONS.LEDGER_SETTINGS_VIEW),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const settings = await LedgerSettingService.getSettings(orgId);
      res.json({ success: true, data: settings });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /finance/ledger/settings
ledgerRouter.patch(
  "/settings",
  requirePermission(PERMISSIONS.LEDGER_SETTINGS_UPDATE),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = req.user!.organizationId!;
      const parsed = updateSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: "Validation failed",
          errors: parsed.error.flatten().fieldErrors,
        });
      }

      const settings = await LedgerSettingService.updateSettings(orgId, parsed.data, req.user?.userId);
      res.json({ success: true, data: settings });
    } catch (err) {
      next(err);
    }
  }
);
