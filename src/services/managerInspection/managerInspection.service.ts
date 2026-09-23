import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { DealAgingVelocityService } from "../dealForecast/dealAgingVelocity.service";
import { DealSlippageService } from "../dealForecast/dealSlippage.service";
import {
  ManagerInspectionDealItem,
  ManagerInspectionResponse,
} from "./types";

export interface ManagerInspectionFilters {
  pipelineId?: string;
  stage?: string;
  ownerId?: string;
  minScore?: number;
  maxScore?: number;
  riskSeverity?: string;
  limit?: number;
}

export class ManagerInspectionService {
  /**
   * Build a risk/health-prioritized inspection queue for sales leadership
   */
  public static async getManagerInspectionQueue(
    organizationId: string,
    filters: ManagerInspectionFilters = {}
  ): Promise<ManagerInspectionResponse> {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    const whereClause: any = {
      organizationId,
      stage: { notIn: ["WON", "LOST", "DEAD"] },
    };

    if (filters.pipelineId) {
      whereClause.pipelineId = filters.pipelineId;
    }
    if (filters.stage) {
      whereClause.stage = filters.stage;
    }
    if (filters.ownerId) {
      whereClause.assignedToId = filters.ownerId;
    }

    const deals = await prisma.deal.findMany({
      where: whereClause,
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        health: true,
        risks: { where: { isActive: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 10 },
        snapshots: true,
        sharedOwners: true,
      },
    });

    const now = new Date();
    let totalPipelineValue = 0;
    let criticalRiskDealsCount = 0;
    let slippedDealsCount = 0;
    let stalledVelocityDealsCount = 0;

    const items: ManagerInspectionDealItem[] = [];

    for (const deal of deals) {
      totalPipelineValue += deal.amount;

      const healthScore = deal.health?.score ?? 70;
      const healthStatus = (deal.health?.status as any) || "HEALTHY";
      if (healthStatus === "CRITICAL") criticalRiskDealsCount++;

      const aging = DealAgingVelocityService.calculateDealAging(deal, now);
      const slippage = DealSlippageService.detectSlippage(deal, now);

      if (slippage.isSlipped) slippedDealsCount++;
      if (aging.currentStageAgeDays > 30) stalledVelocityDealsCount++;

      const activeRisks = deal.risks || [];
      const criticalRisks = activeRisks.filter((r: any) => r.severity === "HIGH");

      // Calculate Manager Priority Rank
      // Higher rank = more critical / urgent for manager intervention
      let priorityRank = 0;
      if (healthStatus === "CRITICAL") priorityRank += 60;
      else if (healthStatus === "WARNING") priorityRank += 30;

      priorityRank += activeRisks.length * 10;
      priorityRank += criticalRisks.length * 20;

      if (slippage.isSlipped) {
        priorityRank += Math.min(40, slippage.daysSlipped);
      }

      if (aging.currentStageAgeDays > 30) {
        priorityRank += 25;
      }

      // Proximity to close date (within 14 days)
      if (deal.closeDate) {
        const daysToClose = Math.floor(
          (deal.closeDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
        );
        if (daysToClose >= 0 && daysToClose <= 14) {
          priorityRank += 15;
        }
      }

      // Filter by minScore / maxScore if provided
      if (filters.minScore !== undefined && healthScore < filters.minScore) {
        continue;
      }
      if (filters.maxScore !== undefined && healthScore > filters.maxScore) {
        continue;
      }

      // Filter by riskSeverity if provided
      if (filters.riskSeverity) {
        const hasMatchingSeverity = activeRisks.some(
          (r: any) => r.severity.toUpperCase() === filters.riskSeverity!.toUpperCase()
        );
        if (!hasMatchingSeverity) continue;
      }

      items.push({
        id: deal.id,
        name: deal.name,
        stage: deal.stage,
        amount: deal.amount,
        currency: deal.currency,
        closeDate: deal.closeDate,
        opportunityType: (deal as any).opportunityType || "NEW_BUSINESS",
        region: (deal as any).region,
        channelType: (deal as any).channelType || "DIRECT",
        partnerName: (deal as any).partnerName,
        healthScore,
        healthStatus,
        activeRisksCount: activeRisks.length,
        criticalRisksCount: criticalRisks.length,
        isSlipped: slippage.isSlipped,
        daysSlipped: slippage.daysSlipped,
        currentStageAgeDays: aging.currentStageAgeDays,
        velocityAssessment: aging.currentStageAgeDays > 30 ? "SLOW" : "NORMAL",
        priorityRank,
        assignedTo: deal.assignedTo,
        sharedOwnersCount: deal.sharedOwners?.length || 0,
      });
    }

    // Sort descending by priorityRank (most critical first)
    items.sort((a, b) => b.priorityRank - a.priorityRank);

    const limit = filters.limit ? Math.min(100, Math.max(1, filters.limit)) : 50;
    const finalItems = items.slice(0, limit);

    return {
      organizationId,
      inspectedAt: now,
      portfolioMetrics: {
        totalDealsInspected: finalItems.length,
        totalPipelineValue,
        criticalRiskDealsCount,
        slippedDealsCount,
        stalledVelocityDealsCount,
      },
      deals: finalItems,
    };
  }
}

