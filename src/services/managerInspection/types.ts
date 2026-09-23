export type NbaActionType =
  | "SCHEDULE_MEETING"
  | "SEND_FOLLOW_UP"
  | "REQUEST_DISCOUNT_APPROVAL"
  | "UPDATE_CLOSE_DATE"
  | "TRIGGER_AGENT_TASK"
  | "LEGAL_ESCALATION";

export type NbaProposalStatus = "PENDING" | "ACCEPTED" | "REJECTED";

export interface EvidenceReference {
  type: "HEALTH" | "RISK" | "SLIPPAGE" | "VELOCITY" | "STAGE_CHANGE";
  id?: string;
  detector?: string;
  severity?: string;
  timestamp?: Date;
  summary: string;
}

export interface NbaProposalDto {
  id: string;
  dealId: string;
  actionType: NbaActionType;
  title: string;
  rationale: string;
  evidenceReferences: EvidenceReference[];
  priority: "HIGH" | "MEDIUM" | "LOW";
  status: NbaProposalStatus;
  suggestedPayload: Record<string, any>;
  decisionNotes?: string | null;
  decidedById?: string | null;
  decidedAt?: Date | null;
  executionId?: string | null;
  executedAt?: Date | null;
  createdAt: Date;
}

export interface NbaDecisionInput {
  action: "ACCEPT" | "REJECT";
  notes?: string;
  payloadOverride?: Record<string, any>;
}

export interface ManagerInspectionDealItem {
  id: string;
  name: string;
  stage: string;
  amount: number;
  currency: string;
  closeDate: Date | null;
  opportunityType: string;
  region?: string | null;
  channelType: string;
  partnerName?: string | null;
  healthScore: number;
  healthStatus: "HEALTHY" | "WARNING" | "CRITICAL";
  activeRisksCount: number;
  criticalRisksCount: number;
  isSlipped: boolean;
  daysSlipped: number;
  currentStageAgeDays: number;
  velocityAssessment: "FAST" | "NORMAL" | "SLOW" | "STALLED";
  priorityRank: number; // Computed risk priority score (higher = needs more immediate manager attention)
  assignedTo?: { id: string; name: string; email: string } | null;
  sharedOwnersCount: number;
}

export interface ManagerInspectionResponse {
  organizationId: string;
  inspectedAt: Date;
  portfolioMetrics: {
    totalDealsInspected: number;
    totalPipelineValue: number;
    criticalRiskDealsCount: number;
    slippedDealsCount: number;
    stalledVelocityDealsCount: number;
  };
  deals: ManagerInspectionDealItem[];
}

export interface DealManagerSummary {
  dealId: string;
  dealName: string;
  stage: string;
  amount: number;
  currency: string;
  opportunityType: string;
  generatedAt: Date;
  evidenceTimestamp: Date;
  executiveNarrative: string;
  keySignals: {
    healthScore: number;
    healthStatus: string;
    isSlipped: boolean;
    daysSlipped: number;
    stageVelocity: string;
    stageAgeDays: number;
  };
  activeRisks: Array<{
    riskType: string;
    severity: string;
    reason: string;
    detectedAt: Date;
  }>;
  nextBestActions: NbaProposalDto[];
}

export interface PipelineSummaryResponse {
  organizationId: string;
  generatedAt: Date;
  evidenceTimestamp: Date;
  reportingPeriod: string;
  totalDeals: number;
  totalPipelineValue: number;
  healthDistribution: {
    healthyCount: number;
    warningCount: number;
    criticalCount: number;
  };
  opportunityTypeBreakdown: Record<string, { count: number; totalAmount: number }>;
  topRiskCategories: Array<{ riskType: string; count: number }>;
  executiveOverview: string;
}

