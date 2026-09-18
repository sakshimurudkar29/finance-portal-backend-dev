/**
 * contracts/day4AgentContracts.ts
 * ─────────────────────────────────────────────────────────────
 * Standardized data contracts for Day 4 Core Production Agents:
 * 1. Research Agent
 * 2. Lead Qualification Agent
 * 3. Sales Preparation Agent
 *
 * All agents return structured output conforming to AgentExecutionOutputPayload.
 */

export type AgentExecutionOutcomeStatus =
  | 'SUCCESS'
  | 'SUGGESTION_ONLY'
  | 'APPROVAL_REQUIRED'
  | 'BLOCKED';

export type EvidenceSourceType =
  | 'CRM_RECORD'
  | 'ACTIVITY'
  | 'SIGNAL'
  | 'EXTERNAL_SOURCE'
  | 'ENRICHMENT';

export interface AgentEvidenceItem {
  id: string;
  type: EvidenceSourceType;
  source: string;
  title: string;
  summary: string;
  confidence?: number;
  timestamp?: string;
  url?: string;
  metadata?: Record<string, any>;
}

export interface AgentRecommendation {
  id: string;
  title: string;
  reason: string;
  actionType?: string;
  suggestedAction?: {
    toolName?: string;
    action: string;
    parameters?: Record<string, any>;
  };
  evidenceIds: string[];
  priority?: 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface AgentExecutionOutputPayload<TMetrics = Record<string, any>, TDetails = Record<string, any>> {
  executionId: string;
  agentSlug: string;
  agentName: string;
  status: AgentExecutionOutcomeStatus;
  confidence: number; // 0.0 to 1.0
  summary: string;
  recommendations: AgentRecommendation[];
  evidence: AgentEvidenceItem[];
  metrics: TMetrics;
  details: TDetails;
  warnings?: string[];
}

// ─── Research Agent Specifics ───────────────────────────────────────────────

export interface ResearchAgentInput {
  entityType: 'lead' | 'contact' | 'account';
  entityId: string;
  includeExternalEnrichment?: boolean;
}

export interface ResearchAgentMetrics {
  crmRecordsInspected: number;
  externalSourcesConsulted: number;
  enrichmentFreshness: string;
  dataCompletenessScore: number;
}

// ─── Lead Qualification Agent Specifics ─────────────────────────────────────

export interface LeadQualificationAgentInput {
  leadId: string;
  forceRecalculate?: boolean;
}

export interface LeadQualificationMetrics {
  overallScore: number;
  fitScore: number;
  intentScore: number;
  engagementScore: number;
  customerAffinityScore: number;
  qualificationStatus: 'QUALIFIED' | 'UNQUALIFIED' | 'REVIEW_NEEDED';
  intentLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'VERY_HIGH';
}

// ─── Sales Preparation Agent Specifics ──────────────────────────────────────

export interface SalesPrepAgentInput {
  customerId?: string;
  dealId?: string;
  leadId?: string;
  meetingMetadata?: {
    title?: string;
    date?: string;
    participants?: string[];
    purpose?: string;
    duration?: number;
  };
}

export interface SalesPrepStakeholder {
  name: string;
  role: string;
  sentiment?: 'CHAMPION' | 'NEUTRAL' | 'SKEPTIC' | 'DECISION_MAKER';
  notes?: string;
}

export interface SalesPrepMetrics {
  dealStage?: string;
  dealValue?: number;
  historicalInteractionsCount: number;
  identifiedRiskCount: number;
  stakeholdersCount: number;
}
