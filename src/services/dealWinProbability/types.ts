/**
 * Types and interfaces for BE-2 Day 3 Win Probability, Prediction Snapshots & Calibration
 */

export interface DealFeatureVector {
  dealId: string;
  stage: string;
  amount: number;
  currency: string;
  ageDays: number;
  touchpointsCount: number;
  healthScore: number | null;
  activeRisksCount: number;
  hasDecisionMaker: boolean;
  pipelineId: string | null;
  pipelineStageId: string | null;
  stageOrder: number | null;
  outcome?: 1 | 0; // 1 = WON, 0 = LOST/DEAD
  evidenceTimestamp: Date;
}

export interface HistoricalOutcomeDataset {
  organizationId: string;
  totalClosed: number;
  totalWon: number;
  totalLost: number;
  baseWinRate: number; // Smoothed empirical prior
  stageWinRates: Record<string, { total: number; won: number; winRate: number }>;
  medianTouchpointsWon: number;
  medianTouchpointsLost: number;
  avgHealthScoreWon: number;
  avgHealthScoreLost: number;
  sampleSizeConfidence: number; // 0.0 - 1.0 based on sample size
  extractedAt: Date;
}

export interface FactorBreakdown {
  baseWinRate: number;
  stageRate: number;
  engagementMultiplier: number;
  healthAdjustment: number;
  riskPenalty: number;
  velocityAdjustment: number;
  logOddsFinal: number;
}

export interface WinProbabilityPrediction {
  probability: number; // 0.0 - 100.0%
  confidence: number; // 0.0 - 1.0
  predictedOutcome: "WON" | "LOST";
  modelVersion: string;
  evidenceTimestamp: Date;
  predictionTimestamp: Date;
  features: DealFeatureVector;
  factorBreakdown: FactorBreakdown;
  metadata: Record<string, any>;
}

export interface CalibrationBucket {
  bin: string; // e.g. "0.0-0.2"
  sampleCount: number;
  meanPredicted: number;
  actualWinRate: number;
}

export interface CalibrationEvaluationResult {
  sampleSize: number;
  actualWinRate: number;
  predictedWinRate: number;
  brierScore: number;
  calibrationError: number;
  modelVersion: string;
  evaluatedAt: Date;
  buckets: CalibrationBucket[];
}

