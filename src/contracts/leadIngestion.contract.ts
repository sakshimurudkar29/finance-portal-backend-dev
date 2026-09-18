import { LeadStatus } from "@prisma/client";

/**
 * Controlled enumeration of all supported lead ingestion channels.
 */
export const LEAD_INGESTION_CHANNELS = [
  "FORMS",
  "WEBSITE",
  "CHAT",
  "CALLS",
  "WHATSAPP",
  "REFERRALS",
  "IMPORTS",
] as const;

export type LeadIngestionChannel = (typeof LEAD_INGESTION_CHANNELS)[number];

/**
 * Identity keys extracted and computed for cross-channel traceability,
 * deduplication, and customer identity resolution.
 */
export interface LeadIdentityKeys {
  /**
   * Deterministic composite hash for deduplication.
   * Typically sha256(orgId:channel:sourceId) or sha256(orgId:email) or sha256(orgId:phone).
   */
  dedupeKey: string;

  /**
   * Normalized RFC 5322 lowercase email key.
   */
  emailKey?: string | null;

  /**
   * Normalized ITU-T E.164 phone key.
   */
  phoneKey?: string | null;

  /**
   * Normalized external system identifier key (e.g., meta:msg_123 or form:sub_456).
   */
  externalKey?: string | null;
}

/**
 * Explicit consent and preference context supplied during lead ingestion.
 */
export interface LeadConsentInfo {
  /**
   * Whether explicit marketing/contact consent was given by the user.
   */
  consentGiven: boolean;

  /**
   * ISO timestamp of when consent was captured.
   */
  consentTimestamp?: string | null;

  /**
   * Preferred communication channel (e.g. WHATSAPP, EMAIL, PHONE).
   */
  preferredChannel?: string | null;

  /**
   * Explicit opt-out flag (Do Not Contact).
   */
  doNotContact: boolean;
}

/**
 * Canonical normalized Lead Ingestion contract produced by every channel adapter.
 * Separates canonical core fields, source metadata, identity keys, and consent.
 */
export interface NormalizedLeadContract {
  /**
   * Optional stable lead ID if pre-assigned or updating an existing entity.
   */
  leadId?: string;

  /**
   * Tenant boundary identifier. Strictly scoped.
   */
  organizationId: string;

  /**
   * Controlled channel category.
   */
  channel: LeadIngestionChannel;

  /**
   * Specific source provider or sub-system name (e.g., WEBSITE_FORM, FACEBOOK_LEADS, GOOGLE_LEADS, WHATSAPP_CLOUD).
   */
  source: string;

  /**
   * Source-specific external identifier (e.g. form submission ID, WhatsApp message ID, call SID, external lead ID).
   */
  sourceId?: string | null;

  /**
   * Inbound webhook or message event ID for event-level idempotency tracking.
   */
  eventId?: string | null;

  /**
   * Canonical full name.
   */
  name: string;

  /**
   * First name where parsed or supplied.
   */
  firstName?: string | null;

  /**
   * Last name where parsed or supplied.
   */
  lastName?: string | null;

  /**
   * Raw email as received from source.
   */
  email?: string | null;

  /**
   * Normalized lowercase, trimmed, validated email.
   */
  normalizedEmail?: string | null;

  /**
   * Raw phone number as received from source.
   */
  phone?: string | null;

  /**
   * Normalized ITU-T E.164 phone format.
   */
  normalizedPhone?: string | null;

  /**
   * Company or organization name.
   */
  company?: string | null;

  /**
   * Industry category.
   */
  industry?: string | null;

  /**
   * Company size descriptor.
   */
  companySize?: string | null;

  /**
   * Professional job title.
   */
  jobTitle?: string | null;

  /**
   * City location.
   */
  city?: string | null;

  /**
   * State/Province location.
   */
  state?: string | null;

  /**
   * Country location.
   */
  country?: string | null;

  /**
   * Preferred language code or name.
   */
  language?: string | null;

  /**
   * Postal/PIN code.
   */
  pinCode?: string | null;

  /**
   * Sales territory assignment code.
   */
  territory?: string | null;

  /**
   * Product or service of interest.
   */
  product?: string | null;

  /**
   * Estimated budget/deal value.
   */
  budget?: number | null;

  /**
   * Lead status (defaults to NEW).
   */
  status: LeadStatus;

  /**
   * Optional pre-assigned user/agent ID.
   */
  assignedToId?: string | null;

  /**
   * Normalized categorization tags.
   */
  tags: string[];

  /**
   * Initial note or inquiry message.
   */
  note?: string | null;

  /**
   * Stable identity & deduplication keys.
   */
  identityKeys: LeadIdentityKeys;

  /**
   * Preserved channel-specific metadata without sensitive credentials.
   */
  sourceMetadata: Record<string, any>;

  /**
   * Consent and communication preferences.
   */
  consent?: LeadConsentInfo;

  /**
   * Event occurrence or ingestion receipt timestamp.
   */
  receivedAt: Date;

  /**
   * Optional hash or identifier referencing the raw source payload.
   */
  rawPayloadRef?: string | null;
}

/**
 * Result returned by the lead ingestion pipeline upon successful execution or idempotent return.
 */
export interface LeadIngestionResult {
  /**
   * Ingested or resolved Lead ID.
   */
  leadId: string;

  /**
   * Organization / tenant ID.
   */
  organizationId: string;

  /**
   * Channel used for ingestion.
   */
  channel: LeadIngestionChannel;

  /**
   * Specific provider source name.
   */
  source: string;

  /**
   * Source external identifier.
   */
  sourceId?: string | null;

  /**
   * True if a new Lead entity was created, false if matched/updated.
   */
  isNewLead: boolean;

  /**
   * Outcome status of idempotency / processing evaluation.
   */
  idempotencyResult: "PROCESSED" | "DUPLICATE_IDEMPOTENT" | "UPDATED";

  /**
   * Customer / Contact identity resolution linkage status.
   */
  identityResolution: {
    matched: boolean;
    customerId?: string | null;
    contactId?: string | null;
    matchReason?: string | null;
  };

  /**
   * The resolved lead entity summary.
   */
  lead: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    company: string | null;
    status: string;
    source: string | null;
    assignedToId: string | null;
    createdAt: Date | string;
    updatedAt: Date | string;
  };

  /**
   * ISO timestamp when the ingestion was processed.
   */
  receivedAt: string;
}

/**
 * Ingestion request envelope accepted by unified ingestion endpoints.
 */
export interface LeadIngestionRequest<T = unknown> {
  channel: LeadIngestionChannel;
  payload: T;
  eventId?: string;
  sourceId?: string;
  source?: string;
  assignedToId?: string;
}
