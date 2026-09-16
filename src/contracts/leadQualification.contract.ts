import { FieldFreshnessStatus, OverallFreshnessStatus } from "../types/customerEnrichment";

export type LeadQualificationStatus = "QUALIFIED" | "UNQUALIFIED" | "REVIEW_NEEDED";

export type IntentLevel = "LOW" | "MEDIUM" | "HIGH" | "VERY_HIGH";

export type EvidenceType = "LEAD_FIELD" | "ACTIVITY" | "SIGNAL" | "CUSTOMER_MATCH" | "ENRICHMENT";

export interface EvidenceReferenceDTO {
  type: EvidenceType;
  id: string;
  summary: string;
  timestamp?: string | Date;
}

export interface FactorEvaluationDTO {
  factorId: string;
  name: string;
  rawValue?: unknown;
  derivedScore: number;
  maxScore: number;
  weight: number;
  contribution: number;
  confidence: number;
  explanation: string;
  evidenceRef?: string;
}

export interface LeadQualificationResultDTO {
  leadId: string;
  organizationId: string;
  status: LeadQualificationStatus;
  score: number;
  fitScore: number;
  intentScore: number;
  engagementScore: number;
  confidence: number;
  intentLevel: IntentLevel;
  factors: FactorEvaluationDTO[];
  reasons: string[];
  evidence: EvidenceReferenceDTO[];
  isManualOverride: boolean;
  overriddenById?: string | null;
  overrideReason?: string | null;
  overriddenAt?: string | null;
  modelVersion: string;
  calculatedAt: string;
}

export interface LeadIntentDTO {
  level: IntentLevel;
  score: number;
  confidence: number;
  reasons: string[];
  evidence: EvidenceReferenceDTO[];
}

export interface LeadFitDTO {
  score: number;
  level: "LOW" | "MEDIUM" | "HIGH";
  factors: FactorEvaluationDTO[];
  reasons: string[];
}

export interface LeadEngagementDTO {
  score: number;
  activityCount: number;
  lastActivityAt?: string | null;
  reasons: string[];
}

export interface CustomerAffinityDTO {
  matched: boolean;
  customerId?: string | null;
  customerName?: string | null;
  matchedBy?: string | null;
  confidence: number;
}

export interface LeadEnrichmentFieldDTO {
  fieldName: string;
  fieldValue: string | null;
  provider: string;
  confidence: number;
  fetchedAt: Date | string;
  expiresAt: Date | string;
  freshnessStatus: FieldFreshnessStatus;
  isUserOverride: boolean;
  userOverriddenAt?: Date | string | null;
  overriddenById?: string | null;
  isFresh: boolean;
  isStale: boolean;
  isExpired: boolean;
  isEnriched: boolean;
  explanation: string;
}

export interface LeadEnrichmentStatusDTO {
  leadId: string;
  overallFreshness: OverallFreshnessStatus;
  fields: LeadEnrichmentFieldDTO[];
  lastRefreshedAt: Date | string | null;
  summary: {
    totalFields: number;
    freshCount: number;
    staleCount: number;
    userCorrectedCount: number;
    notEnrichedCount: number;
  };
}

export interface LeadIntelligenceDTO {
  leadId: string;
  organizationId: string;
  qualification: LeadQualificationResultDTO;
  intent: LeadIntentDTO;
  fit: LeadFitDTO;
  engagement: LeadEngagementDTO;
  confidence: number;
  factors: FactorEvaluationDTO[];
  reasons: string[];
  evidence: EvidenceReferenceDTO[];
  modelVersion: string;
  calculatedAt: string;
  enrichment: LeadEnrichmentFieldDTO[];
  customerAffinity?: CustomerAffinityDTO | null;
}
