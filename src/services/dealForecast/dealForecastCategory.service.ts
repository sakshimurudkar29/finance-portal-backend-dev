import { DealForecastCategoryResult, ForecastCategory } from "./types";
import { DealAgingResult } from "./types";

export class DealForecastCategoryService {
  /**
   * Deterministically assign a deal to a forecast category based on stage, probability, health, aging, and risks.
   * Backend is the source of truth.
   */
  public static assignCategory(
    deal: any,
    aging: DealAgingResult,
    winProbability?: number | null
  ): DealForecastCategoryResult {
    const stage = (deal.stage || "").toUpperCase();
    const amount = Number(deal.amount || 0);
    const healthScore = deal.health?.score !== undefined ? Number(deal.health.score) : null;
    const activeCriticalRisks = (deal.risks || []).filter(
      (r: any) => r.isActive !== false && (r.severity === "CRITICAL" || r.severity === "HIGH")
    ).length;

    // Terminal non-won checks
    if (stage === "LOST" || stage === "DEAD") {
      return {
        dealId: deal.id,
        category: "OMITTED",
        reason: "Deal is closed lost/dead.",
        probability: 0,
        healthScore,
        stage,
        isEligibleForRollup: false,
      };
    }

    if (amount <= 0) {
      return {
        dealId: deal.id,
        category: "OMITTED",
        reason: "Deal has zero or negative amount.",
        probability: winProbability ?? 0,
        healthScore,
        stage,
        isEligibleForRollup: false,
      };
    }

    // 1. COMMIT rules: Highest confidence deals
    // Closed WON in period OR HOT stage with high health/probability and no severe slippage
    if (stage === "WON") {
      return {
        dealId: deal.id,
        category: "COMMIT",
        reason: "Closed Won deal.",
        probability: 100.0,
        healthScore,
        stage,
        isEligibleForRollup: true,
      };
    }

    const prob = winProbability !== undefined && winProbability !== null ? winProbability : (stage === "HOT" ? 75 : stage === "WARM" ? 50 : 25);

    const isCommitEligible =
      (stage === "HOT" && (healthScore === null || healthScore >= 60) && activeCriticalRisks === 0 && aging.daysPastCloseDate <= 14) ||
      (prob >= 70.0 && activeCriticalRisks === 0 && aging.daysPastCloseDate <= 14);

    if (isCommitEligible) {
      return {
        dealId: deal.id,
        category: "COMMIT",
        reason: "High stage progression, strong win probability, and clean risk profile.",
        probability: prob,
        healthScore,
        stage,
        isEligibleForRollup: true,
      };
    }

    // 2. BEST CASE rules: Mid-to-high upside deals with moderate risk
    const isBestCaseEligible =
      isCommitEligible ||
      stage === "HOT" ||
      (stage === "WARM" && (healthScore === null || healthScore >= 45) && activeCriticalRisks <= 1 && aging.daysPastCloseDate <= 30) ||
      prob >= 40.0;

    if (isBestCaseEligible) {
      return {
        dealId: deal.id,
        category: "BEST_CASE",
        reason: "Moderate to high closing likelihood with viable upside.",
        probability: prob,
        healthScore,
        stage,
        isEligibleForRollup: true,
      };
    }

    // 3. PIPELINE rules: All other active qualified opportunities
    return {
      dealId: deal.id,
      category: "PIPELINE",
      reason: "Early or uncommitted pipeline opportunity.",
      probability: prob,
      healthScore,
      stage,
      isEligibleForRollup: true,
    };
  }
}

