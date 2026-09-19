import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { DealAgingVelocityService } from "../dealForecast/dealAgingVelocity.service";
import { DealSlippageService } from "../dealForecast/dealSlippage.service";
import { NbaEngineService } from "./nbaEngine.service";
import { DealManagerSummary, PipelineSummaryResponse } from "./types";

export class DealSummaryService {
  /**
   * Generate an automated executive summary with timestamps for an individual deal
   */
  public static async generateDealSummary(
    dealId: string,
    organizationId: string
  ): Promise<DealManagerSummary> {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, organizationId },
      include: {
        health: true,
        risks: { where: { isActive: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 15 },
        snapshots: true,
      },
    });

    if (!deal) {
      throw AppError.notFound("Deal not found");
    }

    const aging = DealAgingVelocityService.calculateDealAging(deal);
    const slippage = DealSlippageService.detectSlippage(deal);
    const health = deal.health;
    const activeRisks = deal.risks || [];

    const generatedAt = new Date();
    // Evidence timestamp is the latest of health calculatedAt, latest risk detectedAt, or activity
    let evidenceTimestamp = deal.updatedAt;
    if (health?.calculatedAt && health.calculatedAt.getTime() > evidenceTimestamp.getTime()) {
      evidenceTimestamp = health.calculatedAt;
    }
    for (const r of activeRisks) {
      if (r.detectedAt.getTime() > evidenceTimestamp.getTime()) {
        evidenceTimestamp = r.detectedAt;
      }
    }

    // Generate or fetch NBA proposals
    const proposals = await NbaEngineService.generateProposalsForDeal(deal.id, organizationId);

    // Synthesize executive narrative
    const statusWord = health?.status || "HEALTHY";
    const riskCount = activeRisks.length;
    const slippageClause = slippage.isSlipped
      ? `slipped by ${slippage.daysSlipped} days past its initial close target`
      : "tracking on schedule against its close target";

    const riskDescriptions = activeRisks.map((r: any) => r.riskType.replace(/_/g, " ").toLowerCase()).join(", ");
    const riskClause =
      riskCount > 0
        ? `Flagged with ${riskCount} active risk factor(s) (${riskDescriptions}).`
        : "No active risk blockers identified.";

    const executiveNarrative =
      `Opportunity "${deal.name}" (${deal.stage} stage, ${deal.currency} ${deal.amount.toLocaleString()}) ` +
      `is currently rated as ${statusWord} with an overall health score of ${health?.score ?? 75}/100. ` +
      `The deal has been open for ${aging.openDays} days (${aging.currentStageAgeDays} days in current stage) and is ${slippageClause}. ` +
      `${riskClause} ${proposals.length} high-priority Next Best Action(s) have been generated to assist the closing cadence.`;

    return {
      dealId: deal.id,
      dealName: deal.name,
      stage: deal.stage,
      amount: deal.amount,
      currency: deal.currency,
      opportunityType: (deal as any).opportunityType || "NEW_BUSINESS",
      generatedAt,
      evidenceTimestamp,
      executiveNarrative,
      keySignals: {
        healthScore: health?.score ?? 75,
        healthStatus: statusWord,
        isSlipped: slippage.isSlipped,
        daysSlipped: slippage.daysSlipped,
        stageVelocity: aging.currentStageAgeDays > 30 ? "SLOW" : "NORMAL",
        stageAgeDays: aging.currentStageAgeDays,
      },
      activeRisks: activeRisks.map((r: any) => ({
        riskType: r.riskType,
        severity: r.severity,
        reason: r.reason,
        detectedAt: r.detectedAt,
      })),
      nextBestActions: proposals,
    };
  }

  /**
   * Generate an automated executive summary with timestamps for an entire organization's pipeline
   */
  public static async generatePipelineSummary(
    organizationId: string
  ): Promise<PipelineSummaryResponse> {
    const deals = await prisma.deal.findMany({
      where: {
        organizationId,
        stage: { notIn: ["WON", "LOST", "DEAD"] },
      },
      include: {
        health: true,
        risks: { where: { isActive: true } },
      },
    });

    const now = new Date();
    let totalPipelineValue = 0;
    let healthyCount = 0;
    let warningCount = 0;
    let criticalCount = 0;

    const typeBreakdown: Record<string, { count: number; totalAmount: number }> = {
      NEW_BUSINESS: { count: 0, totalAmount: 0 },
      RENEWAL: { count: 0, totalAmount: 0 },
      EXPANSION: { count: 0, totalAmount: 0 },
      CROSS_SELL: { count: 0, totalAmount: 0 },
      UPSELL: { count: 0, totalAmount: 0 },
    };

    const riskCounts: Record<string, number> = {};

    for (const deal of deals) {
      totalPipelineValue += deal.amount;
      const status = deal.health?.status || "HEALTHY";
      if (status === "HEALTHY") healthyCount++;
      else if (status === "WARNING") warningCount++;
      else if (status === "CRITICAL") criticalCount++;

      const oppType = (deal as any).opportunityType || "NEW_BUSINESS";
      if (!typeBreakdown[oppType]) {
        typeBreakdown[oppType] = { count: 0, totalAmount: 0 };
      }
      typeBreakdown[oppType].count++;
      typeBreakdown[oppType].totalAmount += deal.amount;

      for (const risk of deal.risks || []) {
        riskCounts[risk.riskType] = (riskCounts[risk.riskType] || 0) + 1;
      }
    }

    const topRiskCategories = Object.entries(riskCounts)
      .map(([riskType, count]) => ({ riskType, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const reportingPeriod = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;

    const executiveOverview =
      `Portfolio analysis across ${deals.length} active opportunities represents ${totalPipelineValue.toLocaleString()} in total pipeline value. ` +
      `${healthyCount} deals (${Math.round((healthyCount / (deals.length || 1)) * 100)}%) are performing normally, ` +
      `while ${criticalCount} critical and ${warningCount} warning deals require proactive manager intervention. ` +
      `Primary risk driver is ${topRiskCategories[0]?.riskType.replace(/_/g, " ") || "none detected"}.`;

    return {
      organizationId,
      generatedAt: now,
      evidenceTimestamp: now,
      reportingPeriod,
      totalDeals: deals.length,
      totalPipelineValue,
      healthDistribution: {
        healthyCount,
        warningCount,
        criticalCount,
      },
      opportunityTypeBreakdown: typeBreakdown,
      topRiskCategories,
      executiveOverview,
    };
  }
}

