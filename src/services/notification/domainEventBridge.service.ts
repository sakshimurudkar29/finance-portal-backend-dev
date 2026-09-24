import {
  DomainEvent,
  TaskLifecycleEventPayload,
  ProjectMilestoneEventPayload,
  MeetingLifecycleEventPayload,
} from "../../contracts/domainEvent.contract";
import { DomainEventService } from "../domainEvent.service";
import { NotificationEventEnvelope } from "../../contracts/notificationEvent.contract";
import { ingestNotificationEvent } from "./eventIngestion.service";
import { logger } from "../../shared/logger";

/**
 * Translates an incoming in-memory DomainEvent into a NotificationEventEnvelope.
 *
 * Supported initial slice:
 * - task.completed
 * - project.milestone_created
 * - meeting.scheduled
 *
 * All other events return null and are safely ignored by the bridge.
 */
export function translateDomainEventToNotificationEnvelope(
  event: DomainEvent
): NotificationEventEnvelope | null {
  switch (event.eventType) {
    case "task.completed": {
      const taskEvent = event as TaskLifecycleEventPayload;
      return {
        eventId: taskEvent.eventId,
        organizationId: taskEvent.organizationId,
        eventType: "TASK.COMPLETED",
        aggregateType: "TASK",
        aggregateId: taskEvent.entityId,
        idempotencyKey: `${taskEvent.organizationId}:task_completed:${taskEvent.entityId}`,
        actor: taskEvent.actorId ? { id: taskEvent.actorId } : undefined,
        payload: {
          title: "Task completed",
          message: `Task "${taskEvent.title}" has been completed.`,
          taskId: taskEvent.entityId,
          taskTitle: taskEvent.title,
          status: "DONE",
          previousStatus: taskEvent.previousStatus,
          priority: taskEvent.priority,
          dueDate: taskEvent.dueDate,
          assignedToId: taskEvent.assignedToId,
          leadId: taskEvent.leadId,
          dealId: taskEvent.dealId,
          projectId: taskEvent.projectId,
        },
        priority: "normal",
        targetRecipients: taskEvent.assignedToId
          ? { userIds: [taskEvent.assignedToId] }
          : undefined,
        deepLink: `/tasks/${taskEvent.entityId}`,
        timestamp: taskEvent.timestamp,
      };
    }

    case "project.milestone_created": {
      const milestoneEvent = event as ProjectMilestoneEventPayload;
      return {
        eventId: milestoneEvent.eventId,
        organizationId: milestoneEvent.organizationId,
        eventType: "PROJECT.MILESTONE_CREATED",
        aggregateType: "PROJECT",
        aggregateId: milestoneEvent.entityId,
        idempotencyKey: `${milestoneEvent.organizationId}:milestone_created:${milestoneEvent.entityId}`,
        actor: milestoneEvent.actorId ? { id: milestoneEvent.actorId } : undefined,
        payload: {
          title: "Milestone created",
          message: `New milestone "${milestoneEvent.title}" created.`,
          milestoneId: milestoneEvent.entityId,
          projectId: milestoneEvent.projectId,
          milestoneTitle: milestoneEvent.title,
          description: milestoneEvent.description,
          dueDate: milestoneEvent.dueDate,
          allowSelfNotification: true,
        },
        priority: "normal",
        targetRecipients: milestoneEvent.actorId
          ? { userIds: [milestoneEvent.actorId] }
          : undefined,
        deepLink: `/projects/${milestoneEvent.projectId}`,
        timestamp: milestoneEvent.timestamp,
      };
    }

    case "meeting.scheduled": {
      const meetingEvent = event as MeetingLifecycleEventPayload;
      return {
        eventId: meetingEvent.eventId,
        organizationId: meetingEvent.organizationId,
        eventType: "MEETING.SCHEDULED",
        aggregateType: "MEETING",
        aggregateId: meetingEvent.entityId,
        idempotencyKey: `${meetingEvent.organizationId}:meeting_scheduled:${meetingEvent.entityId}`,
        actor: meetingEvent.actorId ? { id: meetingEvent.actorId } : undefined,
        payload: {
          title: "Meeting scheduled",
          message: `Meeting "${meetingEvent.title}" has been scheduled.`,
          meetingId: meetingEvent.entityId,
          meetingTitle: meetingEvent.title,
          startTime: meetingEvent.startTime,
          endTime: meetingEvent.endTime,
          location: meetingEvent.location,
          meetingLink: meetingEvent.meetingLink,
          leadId: meetingEvent.leadId,
          dealId: meetingEvent.dealId,
          contactId: meetingEvent.contactId,
          allowSelfNotification: true,
        },
        priority: "normal",
        targetRecipients: meetingEvent.actorId
          ? { userIds: [meetingEvent.actorId] }
          : undefined,
        deepLink: `/meetings/${meetingEvent.entityId}`,
        timestamp: meetingEvent.timestamp,
      };
    }

    default: {
      logger.debug(
        { eventType: event.eventType, eventId: event.eventId },
        `[DomainEventBridge] Ignoring unsupported event: ${event.eventType}`
      );
      return null;
    }
  }
}

/**
 * Global subscriber handler that converts domain events into notification envelopes
 * and passes them to ingestNotificationEvent.
 *
 * Guarantees non-blocking execution: errors are logged and never rethrown to the publisher.
 */
export async function handleDomainEvent(event: DomainEvent): Promise<void> {
  const envelope = translateDomainEventToNotificationEnvelope(event);
  if (!envelope) {
    return;
  }

  try {
    const ingestionResult = await ingestNotificationEvent(envelope);
    if (!ingestionResult.success) {
      logger.warn(
        {
          eventId: event.eventId,
          eventType: event.eventType,
          error: ingestionResult.error,
        },
        `[DomainEventBridge] Ingestion returned unsuccessful result`
      );
    }
  } catch (err) {
    logger.error(
      {
        err,
        eventId: event.eventId,
        eventType: event.eventType,
      },
      `[DomainEventBridge] Unexpected error while ingesting notification event`
    );
  }
}

let activeUnsubscribe: (() => void) | null = null;

/**
 * Idempotently registers the notification bridge subscriber with DomainEventService.
 * If already registered, returns the existing unsubscribe handle without creating duplicates.
 */
export function registerDomainEventBridge(): () => void {
  if (activeUnsubscribe !== null) {
    logger.debug("[DomainEventBridge] Bridge already registered; skipping duplicate subscription");
    return activeUnsubscribe;
  }

  activeUnsubscribe = DomainEventService.subscribeAll(handleDomainEvent);
  logger.info("[DomainEventBridge] Registered DomainEvent -> Notification bridge subscriber");

  return () => {
    unregisterDomainEventBridge();
  };
}

/**
 * Unregisters the bridge subscriber (used for test teardown).
 */
export function unregisterDomainEventBridge(): void {
  if (activeUnsubscribe !== null) {
    activeUnsubscribe();
    activeUnsubscribe = null;
    logger.debug("[DomainEventBridge] Unregistered DomainEvent -> Notification bridge subscriber");
  }
}

/**
 * Returns whether the bridge is currently registered.
 */
export function isDomainEventBridgeRegistered(): boolean {
  return activeUnsubscribe !== null;
}
