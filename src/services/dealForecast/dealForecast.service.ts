import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { DealAgingVelocityService } from "./dealAgingVelocity.service";
import { DealSlippageService } from "./dealSlippage.service";
import { CurrencyConversionService } from "./currencyConversion.service";
import { DealForecastCategoryService } from "./dealForecastCategory.service";
import {
  OrganizationForecastResponse,
  DealForecastDetailResponse,
  ForecastRollupSummary,
} from "./types";

export class DealForecastService {
  public static readonly RULES_VERSION = "1.0.0";

  /**
   * Fetch target deal with its touchpoints, health, risks, activities, and win probability
   */
  public static async fetchDealForForecast(organizationId: string, dealId: string) {
    const deal = await prisma.deal.findFirst({
      where: {
        id: dealId,
        organizationId,
      },
      include: {
        health: {
          select: { score: true, status: true },
        },
        risks: {
          where: { isActive: true },
          select: { id: true, severity: true, riskType: true },
        },
        activities: {
          select: { id: true, type: true, oldStage: true, newStage: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        },
        snapshots: {
          select: { id: true, asOfDate: true, stage: true, amount: true, currency: true },
        },
      },
    });

    if (!deal) {
      throw AppError.notFound(`Deal '${dealId}' not found or belongs to another organization`);
    }

    return deal;
  }

  /**
   * Compute organization-wide forecast rollups with multi-currency conversion
   * and optionally persist an immutable forecast snapshot.
   */
  public static async calculateOrganizationForecast(
    organizationId: string,
    options?: {
      reportingCurrency?: string;
      asOfDate?: Date;
      persistSnapshot?: boolean;
    }
  ): Promise<OrganizationForecastResponse> {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    const reportingCurrency = (options?.reportingCurrency || "USD").toUpperCase();
    const asOfDate = options?.asOfDate || new Date();

    // 1. Fetch all deals for the organization
    const deals = await prisma.deal.findMany({
      where: {
        organizationId,
      },
      include: {
        health: {
          select: { score: true, status: true },
        },
        risks: {
          where: { isActive: true },
          select: { id: true, severity: true, riskType: true },
        },
        activities: {
          select: { id: true, type: true, oldStage: true, newStage: true, createdAt: true },
          orderBy: { createdAt: "desc" },
        },
        snapshots: {
          select: { id: true, asOfDate: true, stage: true, amount: true, currency: true },
        },
      },
    });

    // 2. Load exchange-rates snapshot for conversion
    const exchangeRatesSnapshot = await CurrencyConversionService.getExchangeRatesSnapshot(
      organizationId,
      reportingCurrency,
      asOfDate
    );
    const ratesMap = exchangeRatesSnapshot.rates;

    // 3. Initialize rollups
    const commitSummary: ForecastRollupSummary = {
      dealCount: 0,
      totalAmount: 0,
      convertedAmount: 0,
      dealIds: [],
    };

    const bestCaseSummary: ForecastRollupSummary = {
      dealCount: 0,
      totalAmount: 0,
      convertedAmount: 0,
      dealIds: [],
    };

    const pipelineSummary: ForecastRollupSummary = {
      dealCount: 0,
      totalAmount: 0,
      convertedAmount: 0,
      dealIds: [],
    };

    const categoryBreakdown: Record<string, any[]> = {
      COMMIT: [],
      BEST_CASE: [],
      PIPELINE: [],
      OMITTED: [],
    };

    // 4. Process each deal
    for (const deal of deals) {
      const aging = DealAgingVelocityService.calculateDealAging(deal, asOfDate);
      const categoryResult = DealForecastCategoryService.assignCategory(deal, aging);
      const conversion = CurrencyConversionService.convert(
        Number(deal.amount || 0),
        deal.currency,
        reportingCurrency,
        ratesMap
      );

      const dealContribution = {
        dealId: deal.id,
        name: deal.name,
        stage: deal.stage,
        originalAmount: Number(deal.amount || 0),
        originalCurrency: deal.currency,
        convertedAmount: conversion.convertedAmount,
        rateUsed: conversion.rateUsed,
        category: categoryResult.category,
      };

      categoryBreakdown[categoryResult.category].push(dealContribution);

      if (categoryResult.category === "COMMIT") {
        commitSummary.dealCount += 1;
        commitSummary.totalAmount += Number(deal.amount || 0);
        commitSummary.convertedAmount += conversion.convertedAmount;
        commitSummary.dealIds.push(deal.id);
      } else if (categoryResult.category === "BEST_CASE") {
        bestCaseSummary.dealCount += 1;
        bestCaseSummary.totalAmount += Number(deal.amount || 0);
        bestCaseSummary.convertedAmount += conversion.convertedAmount;
        bestCaseSummary.dealIds.push(deal.id);
      } else if (categoryResult.category === "PIPELINE") {
        pipelineSummary.dealCount += 1;
        pipelineSummary.totalAmount += Number(deal.amount || 0);
        pipelineSummary.convertedAmount += conversion.convertedAmount;
        pipelineSummary.dealIds.push(deal.id);
      }
    }

    // Round rollup amounts to 2 decimal places
    commitSummary.totalAmount = Math.round(commitSummary.totalAmount * 100) / 100;
    commitSummary.convertedAmount = Math.round(commitSummary.convertedAmount * 100) / 100;

    bestCaseSummary.totalAmount = Math.round(bestCaseSummary.totalAmount * 100) / 100;
    bestCaseSummary.convertedAmount = Math.round(bestCaseSummary.convertedAmount * 100) / 100;

    pipelineSummary.totalAmount = Math.round(pipelineSummary.totalAmount * 100) / 100;
    pipelineSummary.convertedAmount = Math.round(pipelineSummary.convertedAmount * 100) / 100;

    const totalDealsCount =
      commitSummary.dealCount + bestCaseSummary.dealCount + pipelineSummary.dealCount;
    const totalConvertedAmount = Math.round(
      (commitSummary.convertedAmount +
        bestCaseSummary.convertedAmount +
        pipelineSummary.convertedAmount) *
        100
    ) / 100;

    // 5. Persist snapshot if requested or by default
    let snapshotId: string | undefined;
    if (options?.persistSnapshot !== false) {
      const snapshot = await (prisma as any).dealForecastSnapshot.create({
        data: {
          organizationId,
          reportingCurrency,
          commitAmount: commitSummary.convertedAmount,
          commitCount: commitSummary.dealCount,
          bestCaseAmount: bestCaseSummary.convertedAmount,
          bestCaseCount: bestCaseSummary.dealCount,
          pipelineAmount: pipelineSummary.convertedAmount,
          pipelineCount: pipelineSummary.dealCount,
          totalDealsCount,
          totalConvertedAmount,
          exchangeRates: ratesMap as any,
          ratesTimestamp: exchangeRatesSnapshot.ratesTimestamp,
          categoryBreakdown: categoryBreakdown as any,
          rulesVersion: this.RULES_VERSION,
          snapshotTimestamp: asOfDate,
        },
      });
      snapshotId = snapshot.id;
    }

    return {
      organizationId,
      reportingCurrency,
      asOfDate,
      commit: commitSummary,
      bestCase: bestCaseSummary,
      pipeline: pipelineSummary,
      totalDealsCount,
      totalConvertedAmount,
      exchangeRates: ratesMap,
      ratesTimestamp: exchangeRatesSnapshot.ratesTimestamp,
      rulesVersion: this.RULES_VERSION,
      snapshotId,
    };
  }

  /**
   * Sanitizes organization forecast response to remove internal engine implementation
   * details (rulesVersion, raw exchange rates map, ratesTimestamp) for customer-facing views.
   */
  public static sanitizeOrganizationForecast(
    forecast: OrganizationForecastResponse,
    includeTechnical = false
  ): OrganizationForecastResponse {
    if (includeTechnical) return forecast;

    const { rulesVersion, ...customerFacing } = forecast;
    return customerFacing as OrganizationForecastResponse;
  }

  /**
   * Get single deal forecast detail: category, aging, velocity, slippage, and converted contribution
   */
  public static async getDealForecastDetail(
    organizationId: string,
    dealId: string,
    options?: { reportingCurrency?: string; asOfDate?: Date }
  ): Promise<DealForecastDetailResponse> {
    const deal = await this.fetchDealForForecast(organizationId, dealId);
    const asOfDate = options?.asOfDate || new Date();
    const reportingCurrency = (options?.reportingCurrency || "USD").toUpperCase();

    // 1. Calculate aging
    const aging = DealAgingVelocityService.calculateDealAging(deal, asOfDate);

    // 2. Calculate velocity
    const historicalTransitions = await DealAgingVelocityService.loadOrganizationTransitions(
      organizationId
    );
    const velocity = DealAgingVelocityService.calculateDealVelocity(
      deal,
      historicalTransitions,
      asOfDate
    );

    // 3. Detect expected-close slippage
    const slippage = DealSlippageService.detectSlippage(deal, asOfDate);

    // 4. Assign forecast category
    const categoryResult = DealForecastCategoryService.assignCategory(deal, aging);

    // 5. Convert currency
    const ratesSnapshot = await CurrencyConversionService.getExchangeRatesSnapshot(
      organizationId,
      reportingCurrency,
      asOfDate
    );
    const conversion = CurrencyConversionService.convert(
      Number(deal.amount || 0),
      deal.currency,
      reportingCurrency,
      ratesSnapshot.rates
    );

    return {
      dealId: deal.id,
      dealName: deal.name,
      stage: deal.stage,
      amount: Number(deal.amount || 0),
      currency: deal.currency,
      convertedAmount: conversion.convertedAmount,
      reportingCurrency,
      exchangeRateUsed: conversion.rateUsed,
      forecastCategory: categoryResult.category,
      categoryReason: categoryResult.reason,
      aging,
      velocity,
      slippage,
      timestamps: {
        createdAt: new Date(deal.createdAt),
        updatedAt: new Date(deal.updatedAt),
        closeDate: deal.closeDate ? new Date(deal.closeDate) : null,
        asOfDate,
      },
    };
  }

  /**
   * Retrieve historical forecast snapshots for an organization
   */
  public static async getForecastSnapshots(organizationId: string, limit = 50) {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    return (prisma as any).dealForecastSnapshot.findMany({
      where: {
        organizationId,
      },
      orderBy: {
        snapshotTimestamp: "desc",
      },
      take: Math.min(100, Math.max(1, limit)),
    });
  }
}

