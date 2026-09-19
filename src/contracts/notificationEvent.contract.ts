import { z } from "zod";

export const NOTIFICATION_AGGREGATE_TYPES = [
  "LEAD",
  "DEAL",
  "TASK",
  "COMMUNICATION",
  "PAYMENT",
  "INVOICE",
  "PROJECT",
  "SYSTEM",
] as const;
export type NotificationAggregateType = (typeof NOTIFICATION_AGGREGATE_TYPES)[number];

export const NOTIFICATION_CATEGORIES = [
  "LEAD",
  "DEAL",
  "TASK",
  "WHATSAPP",
  "EMAIL",
  "CALL",
  "CALENDAR",
  "PAYMENT",
  "SYSTEM",
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CHANNELS = ["IN_APP", "EMAIL", "PUSH", "WHATSAPP"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_PRIORITIES = ["low", "normal", "high", "critical"] as const;
export type NotificationPriority = (typeof NOTIFICATION_PRIORITIES)[number];

export const NOTIFICATION_EVENT_TYPES = [
  // Lead Events
  "LEAD.CREATED",
  "LEAD.ASSIGNED",
  "LEAD.STAGE_CHANGED",
  "LEAD.STATUS_UPDATED",
  "LEAD.CONVERTED",
  "LEAD.SLA_BREACHED",

  // Deal Events
  "DEAL.CREATED",
  "DEAL.STAGE_CHANGED",
  "DEAL.WON",
  "DEAL.LOST",
  "DEAL.VALUE_UPDATED",

  // Task Events
  "TASK.CREATED",
  "TASK.ASSIGNED",
  "TASK.DUE_SOON",
  "TASK.OVERDUE",
  "TASK.COMPLETED",

  // Communication Events
  "COMMUNICATION.WHATSAPP_RECEIVED",
  "COMMUNICATION.EMAIL_RECEIVED",
  "COMMUNICATION.CALL_MISSED",

  // Payment / Finance Events
  "PAYMENT.RECEIVED",
  "PAYMENT.FAILED",
  "INVOICE.CREATED",
  "INVOICE.OVERDUE",

  // System Events
  "SYSTEM.ALERT",
  "SYSTEM.ANNOUNCEMENT",
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number] | (string & {});

// Actor Schema
export const EventActorSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  avatar: z.string().optional(),
  email: z.string().optional(),
});
export type EventActor = z.infer<typeof EventActorSchema>;

// Channel Preferences Schema
export const NotificationChannelPreferencesSchema = z.object({
  inApp: z.boolean().default(true),
  email: z.boolean().default(false),
  push: z.boolean().default(false),
  whatsapp: z.boolean().default(false),
  sound: z.boolean().default(true),
});
export type NotificationChannelPreferences = z.infer<typeof NotificationChannelPreferencesSchema>;

// Explicit Recipients Override
export const EventRecipientsTargetSchema = z.object({
  userIds: z.array(z.string()).optional(),
  roles: z.array(z.string()).optional(),
  excludeUserIds: z.array(z.string()).optional(),
});
export type EventRecipientsTarget = z.infer<typeof EventRecipientsTargetSchema>;

// The Standard Notification Event Envelope Schema
export const NotificationEventEnvelopeSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
  organizationId: z.string().min(1, "organizationId is required"),
  eventType: z.string().min(1, "eventType is required"),
  aggregateType: z.enum(NOTIFICATION_AGGREGATE_TYPES),
  aggregateId: z.string().min(1, "aggregateId is required"),
  idempotencyKey: z.string().min(1, "idempotencyKey is required"),
  actor: EventActorSchema.optional(),
  payload: z.record(z.any()).default({}),
  timestamp: z.union([z.string().datetime(), z.date()]).default(() => new Date()),
  priority: z.enum(NOTIFICATION_PRIORITIES).optional(),
  targetRecipients: EventRecipientsTargetSchema.optional(),
  metadata: z.record(z.any()).optional(),
  deepLink: z.string().optional(),
  dedupKey: z.string().optional(),
  groupKey: z.string().optional(),
});
export type NotificationEventEnvelope = z.infer<typeof NotificationEventEnvelopeSchema>;

// Orchestrator Processed Result
export interface OrchestratorResult {
  eventId: string;
  status: "PROCESSED" | "SKIPPED_DUPLICATE" | "SUPPRESSED_BY_RULE" | "FAILED";
  reason?: string;
  recipientCount: number;
  notificationsCreated: Array<{
    id: string;
    userId: string;
    title: string;
    channelDeliveries: string[];
  }>;
}
