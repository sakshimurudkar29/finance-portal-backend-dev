import {
  DealFeatureVector,
  HistoricalOutcomeDataset,
  WinProbabilityPrediction,
  FactorBreakdown,
} from "./types";

export class WinProbabilityEngineService {
  public static readonly MODEL_VERSION = "1.0.0";

  /**
   * Deterministic, explainable win probability calculation based on historical deal outcomes.
   * Produces the exact same probability and confidence given identical inputs and reference date.
   */
  public static calculate(
    features: DealFeatureVector,
    historical: HistoricalOutcomeDataset,
    asOfDate: Date = new Date()
  ): WinProbabilityPrediction {
    const stage = (features.stage || "").toUpperCase();

    // 1. Boundary conditions for terminal closed deals
    if (stage === "WON") {
      return {
        probability: 100.0,
        confidence: 1.0,
        predictedOutcome: "WON",
        modelVersion: this.MODEL_VERSION,
        evidenceTimestamp: features.evidenceTimestamp,
        predictionTimestamp: asOfDate,
        features,
        factorBreakdown: {
          baseWinRate: historical.baseWinRate,
          stageRate: 1.0,
          engagementMultiplier: 1.0,
          healthAdjustment: 0.0,
          riskPenalty: 0.0,
          velocityAdjustment: 0.0,
          logOddsFinal: 10.0,
        },
        metadata: {
          status: "CLOSED_WON",
          explanation: "Deal is already closed won.",
        },
      };
    }

    if (stage === "LOST" || stage === "DEAD") {
      return {
        probability: 0.0,
        confidence: 1.0,
        predictedOutcome: "LOST",
        modelVersion: this.MODEL_VERSION,
        evidenceTimestamp: features.evidenceTimestamp,
        predictionTimestamp: asOfDate,
        features,
        factorBreakdown: {
          baseWinRate: historical.baseWinRate,
          stageRate: 0.0,
          engagementMultiplier: 0.0,
          healthAdjustment: 0.0,
          riskPenalty: 0.0,
          velocityAdjustment: 0.0,
          logOddsFinal: -10.0,
        },
        metadata: {
          status: "CLOSED_LOST",
          explanation: "Deal is already closed lost/dead.",
        },
      };
    }

    // 2. Base prior log-odds from historical closed outcomes
    const baseP = Math.max(0.05, Math.min(0.95, historical.baseWinRate));
    const logit0 = Math.log(baseP / (1 - baseP));

    // 3. Stage win rate adjustment
    let stageAdjustment = 0.0;
    const stageStat = historical.stageWinRates[stage];
    if (stageStat && stageStat.total >= 2) {
      const stageP = Math.max(0.05, Math.min(0.95, stageStat.winRate));
      const logitStage = Math.log(stageP / (1 - stageP));
      stageAdjustment = 0.6 * (logitStage - logit0);
    } else {
      // Prior knowledge based on standard stage ordering
      if (stage === "HOT") stageAdjustment = 0.55;
      else if (stage === "WARM") stageAdjustment = 0.15;
      else if (stage === "NEW") stageAdjustment = -0.35;
    }

    // 4. Engagement adjustment
    let engagementAdjustment = 0.0;
    const medWon = historical.medianTouchpointsWon || 4;
    const medLost = historical.medianTouchpointsLost || 1;
    if (features.touchpointsCount >= medWon) {
      engagementAdjustment = 0.45;
    } else if (features.touchpointsCount <= medLost) {
      engagementAdjustment = -0.45;
    } else {
      // Linear interpolation between lost and won medians
      const ratio = (features.touchpointsCount - medLost) / Math.max(1, medWon - medLost);
      engagementAdjustment = (ratio - 0.5) * 0.8;
    }

    // 5. Deal health adjustment
    let healthAdjustment = 0.0;
    if (features.healthScore !== null) {
      if (features.healthScore >= 75) {
        healthAdjustment = 0.5 + 0.3 * ((features.healthScore - 75) / 25);
      } else if (features.healthScore < 50) {
        healthAdjustment = -0.5 - 0.4 * ((50 - features.healthScore) / 50);
      } else {
        healthAdjustment = 0.1 * ((features.healthScore - 50) / 25);
      }
    }

    // 6. Active risks penalty
    const riskPenalty = -0.3 * Math.min(4, features.activeRisksCount);

    // 7. Decision maker alignment
    const dmAdjustment = features.hasDecisionMaker ? 0.25 : -0.2;

    // 8. Velocity / Deal age adjustment
    let velocityAdjustment = 0.0;
    if (features.ageDays > 90) {
      velocityAdjustment = -0.4;
    } else if (features.ageDays > 45) {
      velocityAdjustment = -0.2;
    } else if (features.ageDays <= 14) {
      velocityAdjustment = 0.15;
    }

    // 9. Final log-odds summation
    const logOddsFinal =
      logit0 +
      stageAdjustment +
      engagementAdjustment +
      healthAdjustment +
      riskPenalty +
      dmAdjustment +
      velocityAdjustment;

    // Logistic sigmoid transformation
    const rawP = 1 / (1 + Math.exp(-logOddsFinal));
    // Clamp open deals between 1.0% and 99.0%
    const clampedP = Math.max(0.01, Math.min(0.99, rawP));
    const probability = Math.round(clampedP * 1000) / 10; // Round to 1 decimal e.g. 73.5%

    // 10. Confidence calculation (0.0 to 1.0)
    let featureCompleteness = 0.4; // Base for stage and amount
    if (features.healthScore !== null) featureCompleteness += 0.2;
    if (features.touchpointsCount > 0) featureCompleteness += 0.2;
    if (features.hasDecisionMaker) featureCompleteness += 0.2;

    const sampleConfidence = historical.sampleSizeConfidence;
    const confidence = Math.round(
      Math.min(1.0, Math.max(0.2, 0.3 + 0.4 * sampleConfidence + 0.3 * featureCompleteness)) * 100
    ) / 100;

    const factorBreakdown: FactorBreakdown = {
      baseWinRate: Math.round(historical.baseWinRate * 1000) / 10,
      stageRate: Math.round(stageAdjustment * 100) / 100,
      engagementMultiplier: Math.round(engagementAdjustment * 100) / 100,
      healthAdjustment: Math.round(healthAdjustment * 100) / 100,
      riskPenalty: Math.round(riskPenalty * 100) / 100,
      velocityAdjustment: Math.round(velocityAdjustment * 100) / 100,
      logOddsFinal: Math.round(logOddsFinal * 100) / 100,
    };

    return {
      probability,
      confidence,
      predictedOutcome: probability >= 50.0 ? "WON" : "LOST",
      modelVersion: this.MODEL_VERSION,
      evidenceTimestamp: features.evidenceTimestamp,
      predictionTimestamp: asOfDate,
      features,
      factorBreakdown,
      metadata: {
        totalHistoricalClosed: historical.totalClosed,
        totalHistoricalWon: historical.totalWon,
        sampleConfidence,
        featureCompleteness,
      },
    };
  }
}

