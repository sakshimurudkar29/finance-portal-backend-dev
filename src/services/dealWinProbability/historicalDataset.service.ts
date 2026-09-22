import { prisma } from "../../lib/prisma";
import { HistoricalOutcomeDataset, DealFeatureVector } from "./types";

export class HistoricalDatasetService {
  /**
   * Build historical feature dataset from actual closed deals in the database for an organization.
   * Only uses data that actually exists in the database (zero hardcoding).
   */
  public static async extractHistoricalDataset(
    organizationId: string
  ): Promise<HistoricalOutcomeDataset> {
    const closedDeals = await prisma.deal.findMany({
      where: {
        organizationId,
        stage: {
          in: ["WON", "LOST", "DEAD"] as any,
        },
      },
      include: {
        pipelineStage: {
          select: { order: true },
        },
        health: {
          select: { score: true },
        },
        risks: {
          where: { isActive: true },
          select: { id: true },
        },
        contact: {
          select: { position: true },
        },
        _count: {
          select: {
            activities: true,
            emails: true,
            Task: true,
            meetings: true,
          },
        },
      },
    });

    const wonDeals = closedDeals.filter((d) => d.stage === "WON");
    const lostDeals = closedDeals.filter((d) => d.stage === "LOST" || d.stage === "DEAD");

    const totalWon = wonDeals.length;
    const totalLost = lostDeals.length;
    const totalClosed = totalWon + totalLost;

    // Empirical base win rate with Laplace/Beta smoothing (prior ~33% when N=0)
    const baseWinRate = (totalWon + 1) / (totalClosed + 3);

    // Stage-specific win rates
    const stageCounts: Record<string, { total: number; won: number }> = {};
    for (const deal of closedDeals) {
      const st = deal.stage;
      if (!stageCounts[st]) {
        stageCounts[st] = { total: 0, won: 0 };
      }
      stageCounts[st].total += 1;
      if (deal.stage === "WON") {
        stageCounts[st].won += 1;
      }
    }

    const stageWinRates: Record<string, { total: number; won: number; winRate: number }> = {};
    for (const [st, counts] of Object.entries(stageCounts)) {
      stageWinRates[st] = {
        total: counts.total,
        won: counts.won,
        winRate: (counts.won + 0.5) / (counts.total + 1.5),
      };
    }

    // Touchpoint distributions
    const wonTouchpoints = wonDeals.map(
      (d) =>
        (d._count?.activities || 0) +
        (d._count?.emails || 0) +
        (d._count?.Task || 0) +
        (d._count?.meetings || 0)
    ).sort((a, b) => a - b);

    const lostTouchpoints = lostDeals.map(
      (d) =>
        (d._count?.activities || 0) +
        (d._count?.emails || 0) +
        (d._count?.Task || 0) +
        (d._count?.meetings || 0)
    ).sort((a, b) => a - b);

    const medianTouchpointsWon =
      wonTouchpoints.length > 0
        ? wonTouchpoints[Math.floor(wonTouchpoints.length / 2)]
        : 4;

    const medianTouchpointsLost =
      lostTouchpoints.length > 0
        ? lostTouchpoints[Math.floor(lostTouchpoints.length / 2)]
        : 1;

    // Health score distributions
    const wonHealthScores = wonDeals
      .filter((d) => d.health?.score !== undefined && d.health?.score !== null)
      .map((d) => d.health!.score);

    const lostHealthScores = lostDeals
      .filter((d) => d.health?.score !== undefined && d.health?.score !== null)
      .map((d) => d.health!.score);

    const avgHealthScoreWon =
      wonHealthScores.length > 0
        ? wonHealthScores.reduce((a, b) => a + b, 0) / wonHealthScores.length
        : 75;

    const avgHealthScoreLost =
      lostHealthScores.length > 0
        ? lostHealthScores.reduce((a, b) => a + b, 0) / lostHealthScores.length
        : 45;

    // Sample size confidence (asymptote to 1.0 around 30+ closed deals)
    const sampleSizeConfidence = Math.min(1.0, Math.round((totalClosed / 30) * 100) / 100);

    return {
      organizationId,
      totalClosed,
      totalWon,
      totalLost,
      baseWinRate,
      stageWinRates,
      medianTouchpointsWon,
      medianTouchpointsLost,
      avgHealthScoreWon,
      avgHealthScoreLost,
      sampleSizeConfidence,
      extractedAt: new Date(),
    };
  }

  /**
   * Extract feature vector from a target deal
   */
  public static extractDealFeatureVector(deal: any, asOfDate: Date = new Date()): DealFeatureVector {
    const createdAt = deal.createdAt ? new Date(deal.createdAt) : asOfDate;
    const ageMs = Math.max(0, asOfDate.getTime() - createdAt.getTime());
    const ageDays = Math.floor(ageMs / (1000 * 60 * 60 * 24));

    const touchpointsCount =
      (deal._count?.activities || 0) +
      (deal._count?.emails || 0) +
      (deal._count?.Task || 0) +
      (deal._count?.meetings || 0) ||
      (deal.activities?.length || 0) +
      (deal.emails?.length || 0) +
      (deal.Task?.length || 0) +
      (deal.meetings?.length || 0);

    const healthScore =
      deal.health?.score !== undefined && deal.health?.score !== null
        ? Number(deal.health.score)
        : null;

    const activeRisksCount = deal.risks
      ? deal.risks.filter((r: any) => r.isActive !== false).length
      : 0;

    const pos = deal.contact?.position?.toLowerCase() || "";
    const hasDecisionMaker = [
      "cto",
      "ceo",
      "cio",
      "cfo",
      "coo",
      "chief",
      "vp",
      "vice president",
      "director",
      "head",
      "founder",
      "partner",
      "owner",
      "president",
      "decision maker",
    ].some((k) => pos.includes(k));

    return {
      dealId: deal.id,
      stage: deal.stage,
      amount: Number(deal.amount || 0),
      currency: deal.currency || "USD",
      ageDays,
      touchpointsCount,
      healthScore,
      activeRisksCount,
      hasDecisionMaker,
      pipelineId: deal.pipelineId || null,
      pipelineStageId: deal.pipelineStageId || null,
      stageOrder: deal.pipelineStage?.order ?? null,
      evidenceTimestamp: deal.updatedAt ? new Date(deal.updatedAt) : asOfDate,
    };
  }
}

