import { LeadStatus } from "@prisma/client";
import { z } from "zod";
import { LEAD_INGESTION_CHANNELS } from "../contracts/leadIngestion.contract";

/**
 * Controlled Zod schema for lead ingestion channels.
 */
export const leadIngestionChannelEnum = z.enum(LEAD_INGESTION_CHANNELS);

/**
 * Identity keys schema.
 */
export const leadIdentityKeysSchema = z.object({
  dedupeKey: z.string().trim().min(1, "Dedupe key is required"),
  emailKey: z.string().trim().email().nullable().optional(),
  phoneKey: z.string().trim().nullable().optional(),
  externalKey: z.string().trim().nullable().optional(),
});

/**
 * Consent info schema.
 */
export const leadConsentInfoSchema = z.object({
  consentGiven: z.boolean().default(false),
  consentTimestamp: z.string().datetime().nullable().optional(),
  preferredChannel: z.string().trim().nullable().optional(),
  doNotContact: z.boolean().default(false),
});

/**
 * Canonical normalized Lead Contract schema.
 */
export const normalizedLeadContractSchema = z.object({
  leadId: z.string().trim().optional(),
  organizationId: z.string().trim().min(1, "Organization ID is required"),
  channel: leadIngestionChannelEnum,
  source: z.string().trim().min(1, "Source identifier is required"),
  sourceId: z.string().trim().nullable().optional(),
  eventId: z.string().trim().nullable().optional(),

  name: z.string().trim().min(1, "Lead name is required"),
  firstName: z.string().trim().nullable().optional(),
  lastName: z.string().trim().nullable().optional(),

  email: z.string().trim().nullable().optional(),
  normalizedEmail: z.string().trim().email().nullable().optional(),

  phone: z.string().trim().nullable().optional(),
  normalizedPhone: z.string().trim().nullable().optional(),

  company: z.string().trim().nullable().optional(),
  industry: z.string().trim().nullable().optional(),
  companySize: z.string().trim().nullable().optional(),
  jobTitle: z.string().trim().nullable().optional(),

  city: z.string().trim().nullable().optional(),
  state: z.string().trim().nullable().optional(),
  country: z.string().trim().nullable().optional(),
  language: z.string().trim().nullable().optional(),
  pinCode: z.string().trim().nullable().optional(),
  territory: z.string().trim().nullable().optional(),

  product: z.string().trim().nullable().optional(),
  budget: z.number().nonnegative().nullable().optional(),

  status: z.nativeEnum(LeadStatus).default(LeadStatus.NEW),
  assignedToId: z.string().trim().nullable().optional(),

  tags: z.array(z.string().trim().min(1)).default([]),
  note: z.string().trim().nullable().optional(),

  identityKeys: leadIdentityKeysSchema,
  sourceMetadata: z.record(z.unknown()).default({}),
  consent: leadConsentInfoSchema.optional(),

  receivedAt: z.coerce.date(),
  rawPayloadRef: z.string().trim().nullable().optional(),
});

/**
 * Channel-specific Payload Schemas
 */

export const formsPayloadSchema = z.object({
  formId: z.string().trim().optional(),
  submissionId: z.string().trim().optional(),
  name: z.string().trim().min(1, "Lead name is required").optional(),
  fullName: z.string().trim().optional(),
  full_name: z.string().trim().optional(),
  firstName: z.string().trim().optional(),
  first_name: z.string().trim().optional(),
  lastName: z.string().trim().optional(),
  last_name: z.string().trim().optional(),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  phone_number: z.string().trim().optional(),
  company: z.string().trim().optional(),
  company_name: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  job_title: z.string().trim().optional(),
  industry: z.string().trim().optional(),
  companySize: z.string().trim().optional(),
  city: z.string().trim().optional(),
  state: z.string().trim().optional(),
  country: z.string().trim().optional(),
  postal_code: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  territory: z.string().trim().optional(),
  product: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  message: z.string().trim().optional(),
  note: z.string().trim().optional(),
  consentGiven: z.union([z.boolean(), z.string()]).optional(),
  utmSource: z.string().trim().optional(),
  utmMedium: z.string().trim().optional(),
  utmCampaign: z.string().trim().optional(),
  utm_source: z.string().trim().optional(),
  utm_medium: z.string().trim().optional(),
  utm_campaign: z.string().trim().optional(),
  tags: z.array(z.string()).optional(),
}).passthrough();

export const websitePayloadSchema = z.object({
  visitorId: z.string().trim().optional(),
  sessionId: z.string().trim().optional(),
  pageUrl: z.string().trim().optional(),
  page_url: z.string().trim().optional(),
  referrer: z.string().trim().optional(),
  name: z.string().trim().optional(),
  fullName: z.string().trim().optional(),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  company: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  product: z.string().trim().optional(),
  territory: z.string().trim().optional(),
  city: z.string().trim().optional(),
  country: z.string().trim().optional(),
  note: z.string().trim().optional(),
  message: z.string().trim().optional(),
  consentGiven: z.union([z.boolean(), z.string()]).optional(),
  preferredChannel: z.string().trim().optional(),
  utmSource: z.string().trim().optional(),
  utmMedium: z.string().trim().optional(),
  utmCampaign: z.string().trim().optional(),
  utm_source: z.string().trim().optional(),
  utm_medium: z.string().trim().optional(),
  utm_campaign: z.string().trim().optional(),
  tags: z.array(z.string()).optional(),
}).passthrough();

export const chatPayloadSchema = z.object({
  sessionId: z.string().trim().optional(),
  session_id: z.string().trim().optional(),
  messageId: z.string().trim().optional(),
  visitorName: z.string().trim().optional(),
  name: z.string().trim().optional(),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  company: z.string().trim().optional(),
  city: z.string().trim().optional(),
  country: z.string().trim().optional(),
  initialQuery: z.string().trim().optional(),
  initial_query: z.string().trim().optional(),
  transcriptSummary: z.string().trim().optional(),
  transcript: z.string().trim().optional(),
  product: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  tags: z.array(z.string()).optional(),
}).passthrough();

export const callsPayloadSchema = z.object({
  callSid: z.string().trim().optional(),
  call_sid: z.string().trim().optional(),
  callerPhone: z.string().trim().optional(),
  caller_phone: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  calleePhone: z.string().trim().optional(),
  callerName: z.string().trim().optional(),
  name: z.string().trim().optional(),
  company: z.string().trim().optional(),
  durationSeconds: z.union([z.number(), z.string()]).optional(),
  duration: z.union([z.number(), z.string()]).optional(),
  outcome: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  note: z.string().trim().optional(),
  recordingUrl: z.string().trim().optional(),
  recording_url: z.string().trim().optional(),
  agentId: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  product: z.string().trim().optional(),
  tags: z.array(z.string()).optional(),
}).passthrough();

export const whatsappPayloadSchema = z.object({
  metaMessageId: z.string().trim().optional(),
  messageId: z.string().trim().optional(),
  id: z.string().trim().optional(),
  metaPhoneNumberId: z.string().trim().optional(),
  phoneNumber: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  customerName: z.string().trim().optional(),
  name: z.string().trim().optional(),
  message: z.string().trim().optional(),
  text: z.string().trim().optional(),
  extractedData: z.record(z.unknown()).optional(),
  aiConfidence: z.number().optional(),
  consentGiven: z.union([z.boolean(), z.string()]).optional(),
  preferredChannel: z.string().trim().optional(),
  tags: z.array(z.string()).optional(),
}).passthrough();

export const referralsPayloadSchema = z.object({
  referralCode: z.string().trim().optional(),
  referral_code: z.string().trim().optional(),
  referrerName: z.string().trim().optional(),
  referrer_name: z.string().trim().optional(),
  referrerEmail: z.string().trim().optional(),
  referrer_email: z.string().trim().optional(),
  referrerRelationship: z.string().trim().optional(),
  refereeName: z.string().trim().min(1, "Referee name is required").optional(),
  name: z.string().trim().optional(),
  refereeEmail: z.string().trim().optional(),
  email: z.string().trim().optional(),
  refereePhone: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  refereeCompany: z.string().trim().optional(),
  company: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  city: z.string().trim().optional(),
  country: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  product: z.string().trim().optional(),
  referralNotes: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  tags: z.array(z.string()).optional(),
}).passthrough();

export const importsPayloadSchema = z.object({
  importBatchId: z.string().trim().optional(),
  batchId: z.string().trim().optional(),
  rowIndex: z.union([z.number(), z.string()]).optional(),
  fileName: z.string().trim().optional(),
  name: z.string().trim().min(1, "Lead name is required").optional(),
  fullName: z.string().trim().optional(),
  firstName: z.string().trim().optional(),
  lastName: z.string().trim().optional(),
  email: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  company: z.string().trim().optional(),
  jobTitle: z.string().trim().optional(),
  industry: z.string().trim().optional(),
  city: z.string().trim().optional(),
  state: z.string().trim().optional(),
  country: z.string().trim().optional(),
  pinCode: z.string().trim().optional(),
  territory: z.string().trim().optional(),
  product: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).optional(),
  note: z.string().trim().optional(),
  tags: z.union([z.array(z.string()), z.string()]).optional(),
  assignedToId: z.string().trim().optional(),
}).passthrough();

/**
 * Envelope schema for HTTP ingestion endpoints.
 */
export const leadIngestionRequestSchema = z.object({
  channel: leadIngestionChannelEnum,
  payload: z.record(z.unknown()),
  eventId: z.string().trim().optional(),
  sourceId: z.string().trim().optional(),
  source: z.string().trim().optional(),
  assignedToId: z.string().trim().optional(),
});
