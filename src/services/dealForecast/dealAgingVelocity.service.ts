import { prisma } from "../../lib/prisma";
import { DealAgingResult, DealVelocityResult, StageDuration } from "./types";

export class DealAgingVelocityService {
  /**
   * Calculate how long a deal has been open, in its current stage, and past its expected close date
   */
  public static calculateDealAging(deal: any, asOfDate: Date = new Date()): DealAgingResult {
    const createdAt = deal.createdAt ? new Date(deal.createdAt) : asOfDate;
    const openMs = Math.max(0, asOfDate.getTime() - createdAt.getTime());
    const openDays = Math.floor(openMs / (1000 * 60 * 60 * 24));

    // Find when the deal entered its current stage
    let stageEnteredAt = createdAt;
    if (deal.activities && deal.activities.length > 0) {
      const stageActivities = deal.activities
        .filter((a: any) => a.type === "STAGE_CHANGE" || a.newStage === deal.stage)
        .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      if (stageActivities.length > 0 && stageActivities[0].createdAt) {
        stageEnteredAt = new Date(stageActivities[0].createdAt);
      } else if (deal.updatedAt) {
        stageEnteredAt = new Date(deal.updatedAt);
      }
    } else if (deal.updatedAt) {
      stageEnteredAt = new Date(deal.updatedAt);
    }

    const stageAgeMs = Math.max(0, asOfDate.getTime() - stageEnteredAt.getTime());
    const currentStageAgeDays = Math.floor(stageAgeMs / (1000 * 60 * 60 * 24));

    // Expected close date check
    const closeDate = deal.closeDate ? new Date(deal.closeDate) : null;
    const isTerminal = ["WON", "LOST", "DEAD"].includes((deal.stage || "").toUpperCase());
    const isPastCloseDate = closeDate ? asOfDate.getTime() > closeDate.getTime() && !isTerminal : false;
    const daysPastCloseDate = isPastCloseDate
      ? Math.floor((asOfDate.getTime() - closeDate!.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    return {
      dealId: deal.id,
      openDays,
      currentStageAgeDays,
      currentStage: deal.stage,
      isPastCloseDate,
      daysPastCloseDate,
      createdAt,
      stageEnteredAt,
      closeDate,
    };
  }

  /**
   * Calculate stage velocity and historical stage dwell times for a deal
   */
  public static calculateDealVelocity(
    deal: any,
    historicalTransitions: any[] = [],
    asOfDate: Date = new Date()
  ): DealVelocityResult {
    const currentStage = deal.stage;
    const timeSpentInPreviousStages: StageDuration[] = [];

    // Filter and sort activities for this deal
    const dealTransitions = (deal.activities || [])
      .filter((a: any) => a.type === "STAGE_CHANGE" || (a.oldStage && a.newStage))
      .sort((a: any, b: any) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    let prevTime = deal.createdAt ? new Date(deal.createdAt) : asOfDate;
    for (const trans of dealTransitions) {
      const transTime = new Date(trans.createdAt);
      const stageName = trans.oldStage || "NEW";
      const durationMs = Math.max(0, transTime.getTime() - prevTime.getTime());
      const durationDays = Math.floor(durationMs / (1000 * 60 * 60 * 24));

      timeSpentInPreviousStages.push({
        stage: stageName,
        enteredAt: prevTime,
        exitedAt: transTime,
        durationDays,
      });

      prevTime = transTime;
    }

    // Calculate benchmark average velocity for the current stage across organization transitions
    let averageStageVelocityDays = 14; // Default baseline benchmark
    const relevantTransitions = historicalTransitions.filter(
      (t: any) => (t.oldStage === currentStage || t.newStage === currentStage) && t.durationDays
    );

    if (relevantTransitions.length > 0) {
      const totalDays = relevantTransitions.reduce((acc, t) => acc + t.durationDays, 0);
      averageStageVelocityDays = Math.max(1, Math.round(totalDays / relevantTransitions.length));
    }

    // Calculate velocity assessment
    const aging = this.calculateDealAging(deal, asOfDate);
    const stageAge = aging.currentStageAgeDays;

    let velocityAssessment: "FAST" | "NORMAL" | "SLOW" | "STALLED" = "NORMAL";
    if (stageAge > averageStageVelocityDays * 2.0) {
      velocityAssessment = "STALLED";
    } else if (stageAge > averageStageVelocityDays * 1.25) {
      velocityAssessment = "SLOW";
    } else if (stageAge < averageStageVelocityDays * 0.75) {
      velocityAssessment = "FAST";
    }

    return {
      dealId: deal.id,
      currentStage,
      averageStageVelocityDays,
      timeSpentInPreviousStages,
      velocityAssessment,
    };
  }

  /**
   * Load historical stage transitions for an organization to compute real velocity benchmarks
   */
  public static async loadOrganizationTransitions(organizationId: string) {
    const activities = await prisma.dealActivity.findMany({
      where: {
        organizationId,
        type: "STAGE_CHANGE",
      },
      select: {
        dealId: true,
        oldStage: true,
        newStage: true,
        createdAt: true,
      },
      orderBy: {
        createdAt: "asc",
      },
      take: 200,
    });

    // Group by deal and compute duration between consecutive stage changes
    const dealMap = new Map<string, any[]>();
    for (const act of activities) {
      if (!dealMap.has(act.dealId)) dealMap.set(act.dealId, []);
      dealMap.get(act.dealId)!.push(act);
    }

    const transitionsWithDuration: Array<{ oldStage: string; durationDays: number }> = [];
    for (const acts of dealMap.values()) {
      for (let i = 0; i < acts.length - 1; i++) {
        const start = new Date(acts[i].createdAt);
        const end = new Date(acts[i + 1].createdAt);
        const days = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
        if (acts[i].newStage) {
          transitionsWithDuration.push({
            oldStage: acts[i].newStage!,
            durationDays: Math.max(1, days),
          });
        }
      }
    }

    return transitionsWithDuration;
  }
}

