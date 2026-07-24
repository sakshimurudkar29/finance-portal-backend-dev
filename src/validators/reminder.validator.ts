import { z } from "zod";

const reminderChannelValues = ["EMAIL", "WHATSAPP", "BROWSER"] as const;
const reminderRecurrenceValues = ["NONE", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"] as const;
const reminderStatusValues = ["PENDING", "SNOOZED", "COMPLETED", "SKIPPED"] as const;

export const createReminderSchema = z.object({
  title: z.string().min(1),
  message: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  assignedToId: z.string().optional().nullable(),
  dueAt: z.string().datetime(),
  channel: z.enum(reminderChannelValues).optional(),
  recurrence: z.enum(reminderRecurrenceValues).optional(),
  metadata: z.record(z.any()).optional(),
});

export const updateReminderSchema = z.object({
  title: z.string().min(1).optional(),
  message: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  assignedToId: z.string().optional().nullable(),
  dueAt: z.string().datetime().optional(),
  channel: z.enum(reminderChannelValues).optional(),
  recurrence: z.enum(reminderRecurrenceValues).optional(),
  status: z.enum(reminderStatusValues).optional(),
  metadata: z.record(z.any()).optional(),
});

export const snoozeReminderSchema = z.object({
  snoozedUntil: z.string().datetime(),
});
