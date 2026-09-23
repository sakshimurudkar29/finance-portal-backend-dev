import { z } from "zod";

// ============================================================================
// DOMAIN ENTITY TYPES
// ============================================================================

export const DOMAIN_ENTITY_TYPES = [
  "TASK",
  "LEAD",
  "FOLLOW_UP",
  "MEETING",
  "PROJECT_MILESTONE",
] as const;

export type DomainEntityType = (typeof DOMAIN_ENTITY_TYPES)[number];
export const DomainEntityTypeSchema = z.enum(DOMAIN_ENTITY_TYPES);

// ============================================================================
// DOMAIN EVENT TYPES
// ============================================================================

export const TASK_DOMAIN_EVENT_TYPES = [
  "task.created",
  "task.assigned",
  "task.due_date_changed",
  "task.completed",
  "task.cancelled",
  "task.due_soon",
  "task.overdue",
] as const;
export type TaskDomainEventType = (typeof TASK_DOMAIN_EVENT_TYPES)[number];
export const TaskDomainEventTypeSchema = z.enum(TASK_DOMAIN_EVENT_TYPES);

export const FOLLOW_UP_DOMAIN_EVENT_TYPES = [
  "follow_up.scheduled",
  "follow_up.rescheduled",
  "follow_up.due",
  "follow_up.overdue",
  "follow_up.completed",
  "follow_up.cancelled",
  "follow_up.escalated",
] as const;
export type FollowUpDomainEventType = (typeof FOLLOW_UP_DOMAIN_EVENT_TYPES)[number];
export const FollowUpDomainEventTypeSchema = z.enum(FOLLOW_UP_DOMAIN_EVENT_TYPES);

export const MEETING_DOMAIN_EVENT_TYPES = [
  "meeting.scheduled",
  "meeting.rescheduled",
  "meeting.reminder_due",
  "meeting.cancelled",
] as const;
export type MeetingDomainEventType = (typeof MEETING_DOMAIN_EVENT_TYPES)[number];
export const MeetingDomainEventTypeSchema = z.enum(MEETING_DOMAIN_EVENT_TYPES);

export const PROJECT_MILESTONE_DOMAIN_EVENT_TYPES = [
  "project.milestone_created",
  "project.milestone_due_soon",
  "project.milestone_overdue",
  "project.milestone_completed",
] as const;
export type ProjectMilestoneDomainEventType = (typeof PROJECT_MILESTONE_DOMAIN_EVENT_TYPES)[number];
export const ProjectMilestoneDomainEventTypeSchema = z.enum(PROJECT_MILESTONE_DOMAIN_EVENT_TYPES);

export const DOMAIN_EVENT_TYPES = [
  ...TASK_DOMAIN_EVENT_TYPES,
  ...FOLLOW_UP_DOMAIN_EVENT_TYPES,
  ...MEETING_DOMAIN_EVENT_TYPES,
  ...PROJECT_MILESTONE_DOMAIN_EVENT_TYPES,
] as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];
export const DomainEventTypeSchema = z.enum(DOMAIN_EVENT_TYPES);

// ============================================================================
// BASE DOMAIN EVENT ENVELOPE
// ============================================================================

export interface BaseDomainEvent {
  eventId: string;
  eventType: DomainEventType;
  organizationId: string;
  entityId: string;
  entityType: DomainEntityType;
  actorId?: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
}

export const BaseDomainEventSchema = z.object({
  eventId: z.string().min(1, "eventId is required"),
  eventType: DomainEventTypeSchema,
  organizationId: z.string().min(1, "organizationId is required"),
  entityId: z.string().min(1, "entityId is required"),
  entityType: DomainEntityTypeSchema,
  actorId: z.string().optional(),
  timestamp: z.string().min(1, "timestamp is required"),
  metadata: z.record(z.unknown()).optional(),
});

// ============================================================================
// TYPED EVENT PAYLOADS
// ============================================================================

// 1. Task Lifecycle Event Payload
export const TaskLifecycleEventPayloadSchema = BaseDomainEventSchema.extend({
  eventType: TaskDomainEventTypeSchema,
  entityType: z.literal("TASK"),
  title: z.string(),
  status: z.enum(["TODO", "IN_PROGRESS", "DONE"]).optional(),
  previousStatus: z.string().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  dueDate: z.string().nullable().optional(),
  previousDueDate: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  previousAssigneeId: z.string().nullable().optional(),
  leadId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  parentTaskId: z.string().nullable().optional(),
  minutesBefore: z.number().int().optional(),
  hoursOverdue: z.number().optional(),
});
export type TaskLifecycleEventPayload = z.infer<typeof TaskLifecycleEventPayloadSchema>;

// 2. Follow-Up Lifecycle Event Payload
export const FollowUpLifecycleEventPayloadSchema = BaseDomainEventSchema.extend({
  eventType: FollowUpDomainEventTypeSchema,
  entityType: z.literal("FOLLOW_UP"),
  leadId: z.string().min(1, "leadId is required"),
  title: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  callNotes: z.string().nullable().optional(),
  meetingNotes: z.string().nullable().optional(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  status: z.enum(["PENDING", "SCHEDULED", "COMPLETED", "MISSED", "ESCALATED"]).optional(),
  previousStatus: z.string().optional(),
  nextFollowUpAt: z.string().nullable().optional(),
  previousNextFollowUpAt: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  createdById: z.string().optional(),
  escalateToId: z.string().nullable().optional(),
  hoursOverdue: z.number().optional(),
});
export type FollowUpLifecycleEventPayload = z.infer<typeof FollowUpLifecycleEventPayloadSchema>;

// 3. Meeting Lifecycle Event Payload
export const MeetingLifecycleEventPayloadSchema = BaseDomainEventSchema.extend({
  eventType: MeetingDomainEventTypeSchema,
  entityType: z.literal("MEETING"),
  title: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  previousStartTime: z.string().nullable().optional(),
  previousEndTime: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  meetingLink: z.string().nullable().optional(),
  provider: z.string().nullable().optional(),
  leadId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
  contactId: z.string().nullable().optional(),
  isRecurring: z.boolean().optional(),
  recurrenceRule: z.string().nullable().optional(),
  minutesUntil: z.number().int().optional(),
});
export type MeetingLifecycleEventPayload = z.infer<typeof MeetingLifecycleEventPayloadSchema>;

// 4. Project Milestone Lifecycle Event Payload
export const ProjectMilestoneEventPayloadSchema = BaseDomainEventSchema.extend({
  eventType: ProjectMilestoneDomainEventTypeSchema,
  entityType: z.literal("PROJECT_MILESTONE"),
  projectId: z.string().min(1, "projectId is required"),
  title: z.string(),
  description: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  previousDueDate: z.string().nullable().optional(),
  hoursOverdue: z.number().optional(),
});
export type ProjectMilestoneEventPayload = z.infer<typeof ProjectMilestoneEventPayloadSchema>;

// ============================================================================
// DISCRIMINATED UNION & PAYLOAD MAP
// ============================================================================

export const DomainEventSchema = z.discriminatedUnion("entityType", [
  TaskLifecycleEventPayloadSchema,
  FollowUpLifecycleEventPayloadSchema,
  MeetingLifecycleEventPayloadSchema,
  ProjectMilestoneEventPayloadSchema,
]);

export type DomainEvent = z.infer<typeof DomainEventSchema>;

export interface DomainEventPayloadMap {
  // Task
  "task.created": TaskLifecycleEventPayload;
  "task.assigned": TaskLifecycleEventPayload;
  "task.due_date_changed": TaskLifecycleEventPayload;
  "task.completed": TaskLifecycleEventPayload;
  "task.cancelled": TaskLifecycleEventPayload;
  "task.due_soon": TaskLifecycleEventPayload;
  "task.overdue": TaskLifecycleEventPayload;

  // Follow-up
  "follow_up.scheduled": FollowUpLifecycleEventPayload;
  "follow_up.rescheduled": FollowUpLifecycleEventPayload;
  "follow_up.due": FollowUpLifecycleEventPayload;
  "follow_up.overdue": FollowUpLifecycleEventPayload;
  "follow_up.completed": FollowUpLifecycleEventPayload;
  "follow_up.cancelled": FollowUpLifecycleEventPayload;
  "follow_up.escalated": FollowUpLifecycleEventPayload;

  // Meeting
  "meeting.scheduled": MeetingLifecycleEventPayload;
  "meeting.rescheduled": MeetingLifecycleEventPayload;
  "meeting.reminder_due": MeetingLifecycleEventPayload;
  "meeting.cancelled": MeetingLifecycleEventPayload;

  // Project milestone
  "project.milestone_created": ProjectMilestoneEventPayload;
  "project.milestone_due_soon": ProjectMilestoneEventPayload;
  "project.milestone_overdue": ProjectMilestoneEventPayload;
  "project.milestone_completed": ProjectMilestoneEventPayload;
}
