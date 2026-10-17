import { z } from "zod";
import { ACTIVITY_CHANNELS, DUPLICATE_STATUSES, IDENTITY_RESOLUTION_STATUSES, MANUAL_REVIEW_STATUSES } from "../contracts/capturedActivity.contract";

export const activityChannelSchema = z.enum(ACTIVITY_CHANNELS);
export const duplicateStatusSchema = z.enum(DUPLICATE_STATUSES);
export const identityResolutionStatusSchema = z.enum(IDENTITY_RESOLUTION_STATUSES);
export const manualReviewStatusSchema = z.enum(MANUAL_REVIEW_STATUSES);

export const emailIngestionPayloadSchema = z.object({
  messageId: z.string().optional(),
  threadId: z.string().optional(),
  from: z.string().min(1, "Sender email is required"),
  to: z.union([z.string(), z.array(z.string())]),
  cc: z.array(z.string()).optional(),
  bcc: z.array(z.string()).optional(),
  subject: z.string().optional(),
  body: z.string().min(1, "Email body is required"),
  occurredAt: z.union([z.string(), z.date()]).optional(),
});

export const calendarIngestionPayloadSchema = z.object({
  eventId: z.string().optional(),
  title: z.string().min(1, "Event title is required"),
  organizer: z.string().min(1, "Organizer email or name is required"),
  attendees: z.array(z.string()).optional().default([]),
  startTime: z.union([z.string(), z.date()]),
  endTime: z.union([z.string(), z.date()]),
  location: z.string().optional().nullable(),
  meetingLink: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
});

export const callIngestionPayloadSchema = z.object({
  callSid: z.string().optional(),
  callId: z.string().optional(),
  caller: z.string().min(1, "Caller identifier is required"),
  callee: z.string().min(1, "Callee identifier is required"),
  direction: z.enum(["INBOUND", "OUTBOUND"]).optional().default("OUTBOUND"),
  duration: z.coerce.number().int().nonnegative().optional().default(0),
  status: z.string().optional().default("COMPLETED"),
  recordingUrl: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  occurredAt: z.union([z.string(), z.date()]).optional(),
});

export const meetingIngestionPayloadSchema = z.object({
  meetingId: z.string().optional(),
  title: z.string().min(1, "Meeting title is required"),
  provider: z.string().optional(),
  organizer: z.string().optional(),
  attendees: z.array(
    z.union([
      z.string(),
      z.object({
        email: z.string(),
        name: z.string().optional(),
      }),
    ])
  ).optional().default([]),
  startTime: z.union([z.string(), z.date()]),
  endTime: z.union([z.string(), z.date()]),
  joinUrl: z.string().optional().nullable(),
  recordingUrl: z.string().optional().nullable(),
  transcript: z.string().optional().nullable(),
  summary: z.string().optional().nullable(),
});

export const whatsappIngestionPayloadSchema = z.object({
  metaMessageId: z.string().optional(),
  messageId: z.string().optional(),
  from: z.string().min(1, "Sender phone number is required"),
  to: z.string().optional(),
  direction: z.enum(["INBOUND", "OUTBOUND"]).optional().default("INBOUND"),
  text: z.string().min(1, "Message text is required"),
  mediaUrl: z.string().optional().nullable(),
  occurredAt: z.union([z.string(), z.date()]).optional(),
});

export const activityIngestionRequestSchema = z.object({
  channel: activityChannelSchema.optional(),
  source: z.string().optional(),
  externalId: z.string().optional(),
  payload: z.unknown(),
  occurredAt: z.union([z.string(), z.date()]).optional(),
  customerId: z.string().optional(),
  contactId: z.string().optional(),
  companyId: z.string().optional(),
  dealId: z.string().optional(),
  leadId: z.string().optional(),
});

export const activityQuerySchema = z.object({
  channel: activityChannelSchema.optional(),
  customerId: z.string().optional(),
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  companyId: z.string().optional(),
  leadId: z.string().optional(),
  identityStatus: identityResolutionStatusSchema.optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const manualReviewResolveSchema = z.object({
  customerId: z.string().optional(),
  dealId: z.string().optional(),
  decision: z.enum(["LINKED_EXISTING", "CREATED_NEW"]).default("LINKED_EXISTING"),
  notes: z.string().optional(),
});

export const manualReviewDismissSchema = z.object({
  notes: z.string().optional(),
});
