/**
 * Canonical CRM signal contract. Every producer maps its native payload into
 * this envelope before persistence; source-specific values live in payload.
 */
export const LEAD_SIGNAL_SOURCES = [
  "LEAD",
  "ACTIVITY",
  "EMAIL",
  "MEETING",
  "WEBHOOK",
  "TIMELINE",
] as const;

export type LeadSignalSource = (typeof LEAD_SIGNAL_SOURCES)[number];

/** The supported source-to-event mapping; add a new event here before producing it. */
export const LEAD_SIGNAL_EVENT_TYPES = {
  LEAD: ["CREATED", "UPDATED", "STATUS_CHANGED", "ASSIGNED"],
  ACTIVITY: ["CREATED"],
  EMAIL: ["SENT", "RECEIVED", "OPENED", "CLICKED", "BOUNCED"],
  MEETING: ["SCHEDULED", "UPDATED", "COMPLETED", "CANCELLED"],
  WEBHOOK: ["RECEIVED", "PROCESSED", "FAILED"],
  TIMELINE: ["ENTRY_CREATED"],
} as const;

export type LeadSignalEventType = {
  [S in LeadSignalSource]: `${S}.${(typeof LEAD_SIGNAL_EVENT_TYPES)[S][number]}`
}[LeadSignalSource];

export interface CanonicalLeadSignal {
  organizationId: string;
  leadId: string;
  source: LeadSignalSource;
  /** Source-qualified type, for example `EMAIL.RECEIVED`. */
  eventType: LeadSignalEventType;
  occurredAt: Date;
  /** Stable producer-generated key; one key may create exactly one signal. */
  idempotencyKey: string;
  /** Original source data, normalized only enough to be JSON-safe. */
  payload: Record<string, unknown>;
}

export interface ScoreDimensionDTO {
  key: string;
  label: string;
  score: number;
  maxScore?: number;
  evidence: Array<{ factorKey: string; contribution: number; evidence: Record<string, unknown> }>;
}

/** Frozen response returned by scoring/intelligence consumers. */
export interface LeadIntelligenceResponseDTO {
  leadId: string;
  organizationId: string;
  score: { total: number; max?: number; configVersion: number; generatedAt: Date };
  dimensions: ScoreDimensionDTO[];
  nextBestActions: Array<{ action: string; rationale: string; priority: number; metadata?: Record<string, unknown> }>;
}
