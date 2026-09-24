export const ACTIVITY_CHANNELS = [
  "EMAIL",
  "CALENDAR",
  "CALLS",
  "MEETINGS",
  "WHATSAPP",
] as const;

export type ActivityChannel = (typeof ACTIVITY_CHANNELS)[number];

export const DUPLICATE_STATUSES = [
  "UNIQUE",
  "EXACT_DUPLICATE",
  "LIKELY_DUPLICATE",
  "CONFLICT",
] as const;

export type DuplicateStatus = (typeof DUPLICATE_STATUSES)[number];

export const IDENTITY_RESOLUTION_STATUSES = [
  "RESOLVED",
  "POTENTIALLY_MATCHED",
  "AMBIGUOUS",
  "UNRESOLVED",
  "MANUAL_REVIEW",
] as const;

export type IdentityResolutionStatus = (typeof IDENTITY_RESOLUTION_STATUSES)[number];

export const MANUAL_REVIEW_STATUSES = [
  "PENDING",
  "RESOLVED",
  "DISMISSED",
] as const;

export type ManualReviewStatus = (typeof MANUAL_REVIEW_STATUSES)[number];

export interface ActivityParticipant {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null; // FROM | TO | CC | BCC | ATTENDEE | ORGANIZER | CALLER | CALLEE | SENDER | RECIPIENT
  isExternal?: boolean;
}

export interface ActivityActor {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface NormalizedActivityContract {
  organizationId: string;
  channel: ActivityChannel;
  activityType: string;
  source: string;
  externalId?: string | null;
  occurredAt: Date;
  receivedAt: Date;
  subject?: string | null;
  content?: string | null;
  actor?: ActivityActor | null;
  participants: ActivityParticipant[];
  customerId?: string | null;
  contactId?: string | null;
  companyId?: string | null;
  dealId?: string | null;
  leadId?: string | null;
  sourceMetadata: Record<string, unknown>;
  rawPayload?: Record<string, unknown>;
}

export interface ActivityIngestionRequest {
  channel?: ActivityChannel;
  source?: string;
  externalId?: string;
  payload: unknown;
  occurredAt?: string | Date;
  dealId?: string;
  customerId?: string;
  contactId?: string;
  companyId?: string;
  leadId?: string;
}

export interface DeduplicationResult {
  isDuplicate: boolean;
  duplicateStatus: DuplicateStatus;
  fingerprint: string;
  idempotencyKey: string;
  confidence: number;
  reason?: string;
  existingActivityId?: string;
}

export interface ActivityIngestionResult {
  activity: any;
  isDuplicate: boolean;
  duplicateStatus: DuplicateStatus;
  deduplicationReason?: string;
  identityStatus: IdentityResolutionStatus;
  identityConfidence?: number;
  manualReviewRequired: boolean;
  manualReviewId?: string;
}
