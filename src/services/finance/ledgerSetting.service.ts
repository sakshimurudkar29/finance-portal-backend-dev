import { GeneralLedgerSetting, RevenueRecognitionPolicy, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { recordLedgerAudit } from "./ledgerAudit.service";

export interface UpdateLedgerSettingInput {
  baseCurrency?: string;
  fiscalYearStartMonth?: number;
  revenueRecognitionPolicy?: RevenueRecognitionPolicy;
  gstOnAdvancesEnabled?: boolean;
  autoPostInvoices?: boolean;
  autoPostPayments?: boolean;
  autoPostExpenses?: boolean;
  requireMakerChecker?: boolean;
  makerCheckerThreshold?: number | string | Prisma.Decimal | null;
}

export class LedgerSettingService {
  /**
   * Retrieves organization ledger settings.
   * If none exists, creates default settings record idempotently.
   */
  static async getSettings(organizationId: string): Promise<GeneralLedgerSetting> {
    let settings = await prisma.generalLedgerSetting.findUnique({
      where: { organizationId },
    });

    if (!settings) {
      settings = await prisma.generalLedgerSetting.create({
        data: {
          organizationId,
          baseCurrency: "INR",
          fiscalYearStartMonth: 4,
          revenueRecognitionPolicy: RevenueRecognitionPolicy.RECOGNIZE_ON_INVOICE,
          gstOnAdvancesEnabled: false,
          autoPostInvoices: true,
          autoPostPayments: true,
          autoPostExpenses: true,
          requireMakerChecker: false,
          makerCheckerThreshold: null,
        },
      });
    }

    return settings;
  }

  static async updateSettings(
    organizationId: string,
    input: UpdateLedgerSettingInput,
    actorUserId?: string
  ): Promise<GeneralLedgerSetting> {
    // 1. Validate currency
    if (input.baseCurrency !== undefined) {
      const code = input.baseCurrency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) {
        throw AppError.badRequest("baseCurrency must be a valid 3-letter ISO code (e.g. INR, USD, EUR).");
      }
      input.baseCurrency = code;
    }

    // 2. Validate fiscalYearStartMonth
    if (input.fiscalYearStartMonth !== undefined) {
      if (
        !Number.isInteger(input.fiscalYearStartMonth) ||
        input.fiscalYearStartMonth < 1 ||
        input.fiscalYearStartMonth > 12
      ) {
        throw AppError.badRequest("fiscalYearStartMonth must be an integer between 1 and 12.");
      }
    }

    // 3. Validate makerCheckerThreshold
    if (input.makerCheckerThreshold !== undefined && input.makerCheckerThreshold !== null) {
      const num = Number(input.makerCheckerThreshold);
      if (isNaN(num) || num < 0) {
        throw AppError.badRequest("makerCheckerThreshold must be a non-negative number.");
      }
    }

    // Ensure settings exist
    await this.getSettings(organizationId);

    const updated = await prisma.generalLedgerSetting.update({
      where: { organizationId },
      data: {
        baseCurrency: input.baseCurrency,
        fiscalYearStartMonth: input.fiscalYearStartMonth,
        revenueRecognitionPolicy: input.revenueRecognitionPolicy,
        gstOnAdvancesEnabled: input.gstOnAdvancesEnabled,
        autoPostInvoices: input.autoPostInvoices,
        autoPostPayments: input.autoPostPayments,
        autoPostExpenses: input.autoPostExpenses,
        requireMakerChecker: input.requireMakerChecker,
        makerCheckerThreshold:
          input.makerCheckerThreshold !== undefined
            ? input.makerCheckerThreshold === null
              ? null
              : new Prisma.Decimal(input.makerCheckerThreshold)
            : undefined,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "LEDGER_SETTINGS_UPDATED",
      entityType: "GeneralLedgerSetting",
      entityId: updated.id,
      metadata: {
        baseCurrency: updated.baseCurrency,
        fiscalYearStartMonth: updated.fiscalYearStartMonth,
        revenueRecognitionPolicy: updated.revenueRecognitionPolicy,
        requireMakerChecker: updated.requireMakerChecker,
        makerCheckerThreshold: updated.makerCheckerThreshold,
      },
    });

    return updated;
  }
}
