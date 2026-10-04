/**
 * Types and interfaces for BE-2 Day 4: Forecasting, Deal Aging, Velocity & Multi-Currency
 */

export type ForecastCategory = "COMMIT" | "BEST_CASE" | "PIPELINE" | "OMITTED";

export interface DealAgingResult {
  dealId: string;
  openDays: number;
  currentStageAgeDays: number;
  currentStage: string;
  isPastCloseDate: boolean;
  daysPastCloseDate: number;
  createdAt: Date;
  stageEnteredAt: Date;
  closeDate: Date | null;
}

export interface StageDuration {
  stage: string;
  enteredAt: Date;
  exitedAt: Date | null;
  durationDays: number;
}

export interface DealVelocityResult {
  dealId: string;
  currentStage: string;
  averageStageVelocityDays: number;
  timeSpentInPreviousStages: StageDuration[];
  velocityAssessment: "FAST" | "NORMAL" | "SLOW" | "STALLED";
}

export interface DealSlippageResult {
  dealId: string;
  isSlipped: boolean;
  daysSlipped: number;
  originalCloseDate: Date | null;
  currentCloseDate: Date | null;
  currentStage: string;
  slippageTimestamp: Date;
  reason: string;
  evidence: Record<string, any>;
}

export interface DealForecastCategoryResult {
  dealId: string;
  category: ForecastCategory;
  reason: string;
  probability: number;
  healthScore: number | null;
  stage: string;
  isEligibleForRollup: boolean;
}

export interface ExchangeRatesSnapshot {
  reportingCurrency: string;
  rates: Record<string, number>; // Rate to multiply source by to get reportingCurrency
  ratesTimestamp: Date;
}

export interface ForecastRollupSummary {
  dealCount: number;
  totalAmount: number;
  convertedAmount: number;
  dealIds: string[];
}

export interface OrganizationForecastResponse {
  organizationId: string;
  reportingCurrency: string;
  asOfDate: Date;
  commit: ForecastRollupSummary;
  bestCase: ForecastRollupSummary;
  pipeline: ForecastRollupSummary;
  totalDealsCount: number;
  totalConvertedAmount: number;
  exchangeRates?: Record<string, number>;
  ratesTimestamp?: Date;
  rulesVersion?: string;
  snapshotId?: string;
}

export interface DealForecastDetailResponse {
  dealId: string;
  dealName: string;
  stage: string;
  amount: number;
  currency: string;
  convertedAmount: number;
  reportingCurrency: string;
  exchangeRateUsed: number;
  forecastCategory: ForecastCategory;
  categoryReason: string;
  aging: DealAgingResult;
  velocity: DealVelocityResult;
  slippage: DealSlippageResult;
  timestamps: {
    createdAt: Date;
    updatedAt: Date;
    closeDate: Date | null;
    asOfDate: Date;
  };
}

