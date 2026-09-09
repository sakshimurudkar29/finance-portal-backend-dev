export type ScoreFactorImpact = "POSITIVE" | "NEUTRAL" | "NEGATIVE";

export type ScoreFactorCategory = "ENGAGEMENT" | "FINANCIAL" | "RELATIONSHIP" | "LIFECYCLE";

export type ScoreTrend = "INCREASING" | "DECREASING" | "STABLE" | "NEW";

export type HealthTier = "EXCELLENT" | "GOOD" | "AT_RISK" | "CRITICAL";

export interface FactorEvidenceReference {
  entityType: "CustomerTimelineEvent" | "Deal" | "Invoice" | "Activity" | "Call" | "Meeting" | "Email" | "Customer";
  entityId: string;
  timestamp?: Date | string;
  description?: string;
  metadata?: Record<string, any>;
}

export interface ScoreFactorDetail {
  factorId: string;
  factorName: string;
  category: ScoreFactorCategory;
  rawValue: number;
  normalizedScore: number;
  weight: number;
  weightedScore: number;
  impact: ScoreFactorImpact;
  explanation: string;
  evidence: FactorEvidenceReference[];
}

export interface CustomerHealthScoreResult {
  customerId: string;
  healthScore: number;
  tier: HealthTier;
  trend: ScoreTrend;
  trendDelta: number;
  modelVersion: string;
  calculatedAt: Date;
  factors: ScoreFactorDetail[];
  evidenceIds: string[];
  snapshotId?: string;
}

export interface ChannelDecayContribution {
  channel: string;
  activityCount: number;
  latestActivityAt: Date | string | null;
  daysSinceLatest: number | null;
  decayedContribution: number;
}

export interface CustomerEngagementScoreResult {
  customerId: string;
  engagementScore: number;
  trend: ScoreTrend;
  trendDelta: number;
  modelVersion: string;
  calculatedAt: Date;
  channelBreakdown: ChannelDecayContribution[];
  activities: Array<{
    id: string;
    type: string;
    channel?: string;
    occurredAt: Date;
    daysSince: number;
    initialWeight?: number;
    decayRate?: number;
    contribution: number;
  }>;
  factors: ScoreFactorDetail[];
  evidenceIds: string[];
  snapshotId?: string;
}

export interface CustomerScoringThresholds {
  trendWindowDays: number;
  trendDeltaThreshold: number;
  tiers: {
    excellent: number;
    good: number;
    atRisk: number;
  };
}

export interface CustomerScoringConfigDTO {
  id?: string;
  organizationId: string;
  modelVersion: string;
  isActive: boolean;
  healthWeights: Record<string, number>;
  decayLambdas: Record<string, number>;
  thresholds: CustomerScoringThresholds;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface UpdateCustomerScoringConfigInput {
  modelVersion?: string;
  isActive?: boolean;
  healthWeights?: Record<string, number>;
  decayLambdas?: Record<string, number>;
  thresholds?: {
    trendWindowDays?: number;
    trendDeltaThreshold?: number;
    tiers?: {
      excellent?: number;
      good?: number;
      atRisk?: number;
    };
  };
}

export interface ScoreCalculationOptions {
  now?: Date;
  modelVersion?: string;
  persistSnapshot?: boolean;
  forceRecalculate?: boolean;
}

export interface ScoreHistoryResult {
  snapshots: any[];
  total: number;
  limit: number;
  offset: number;
}

