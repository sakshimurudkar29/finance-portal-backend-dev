import { DomainEventService } from "../services/domainEvent.service";
import {
  translateDomainEventToNotificationEnvelope,
  registerDomainEventBridge,
  unregisterDomainEventBridge,
  isDomainEventBridgeRegistered,
} from "../services/notification/domainEventBridge.service";
import * as eventIngestionModule from "../services/notification/eventIngestion.service";
import { NotificationEventEnvelopeSchema } from "../contracts/notificationEvent.contract";

jest.mock("../services/notification/eventIngestion.service", () => ({
  ingestNotificationEvent: jest.fn().mockResolvedValue({
    success: true,
    eventId: "evt-mock-id",
    idempotent: false,
    result: {
      eventId: "evt-mock-id",
      status: "PROCESSED",
      recipientCount: 1,
      notificationsCreated: [{ id: "n-1", userId: "u-1", title: "Test", channelDeliveries: ["IN_APP"] }],
    },
  }),
}));

describe("Unit 1: DomainEvent → Notification Pipeline Bridge & Contract Adapter", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    unregisterDomainEventBridge();
    DomainEventService.removeAllSubscribers();
  });

  afterEach(() => {
    unregisterDomainEventBridge();
    DomainEventService.removeAllSubscribers();
  });

  describe("1. Domain Event Translation", () => {
    it("translates task.completed correctly into a valid NotificationEventEnvelope", () => {
      const domainEvent = {
        eventId: "evt-task-1",
        eventType: "task.completed" as const,
        organizationId: "org-1",
        entityId: "task-100",
        entityType: "TASK" as const,
        actorId: "user-actor-1",
        title: "Finish quarterly report",
        status: "DONE" as const,
        previousStatus: "IN_PROGRESS",
        priority: "HIGH" as const,
        dueDate: "2026-09-30T00:00:00.000Z",
        assignedToId: "user-assignee-1",
        leadId: null,
        dealId: null,
        projectId: "proj-1",
        timestamp: "2026-09-21T12:00:00.000Z",
      };

      const envelope = translateDomainEventToNotificationEnvelope(domainEvent);
      expect(envelope).not.toBeNull();
      expect(envelope).toMatchObject({
        eventId: "evt-task-1",
        organizationId: "org-1",
        eventType: "TASK.COMPLETED",
        aggregateType: "TASK",
        aggregateId: "task-100",
        idempotencyKey: "org-1:task_completed:task-100",
        actor: { id: "user-actor-1" },
        priority: "normal",
        deepLink: "/tasks/task-100",
        targetRecipients: { userIds: ["user-assignee-1"] },
      });

      // Verify envelope satisfies Zod schema contract
      const parseResult = NotificationEventEnvelopeSchema.safeParse(envelope);
      expect(parseResult.success).toBe(true);
    });

    it("translates project.milestone_created correctly into a valid NotificationEventEnvelope", () => {
      const domainEvent = {
        eventId: "evt-ms-1",
        eventType: "project.milestone_created" as const,
        organizationId: "org-1",
        entityId: "ms-500",
        entityType: "PROJECT_MILESTONE" as const,
        actorId: "user-pm-1",
        projectId: "proj-99",
        title: "Phase 1 Beta Delivery",
        description: "Milestone for beta release",
        dueDate: "2026-10-15T00:00:00.000Z",
        timestamp: "2026-09-21T12:00:00.000Z",
      };

      const envelope = translateDomainEventToNotificationEnvelope(domainEvent);
      expect(envelope).not.toBeNull();
      expect(envelope).toMatchObject({
        eventId: "evt-ms-1",
        organizationId: "org-1",
        eventType: "PROJECT.MILESTONE_CREATED",
        aggregateType: "PROJECT",
        aggregateId: "ms-500",
        idempotencyKey: "org-1:milestone_created:ms-500",
        actor: { id: "user-pm-1" },
        priority: "normal",
        deepLink: "/projects/proj-99",
        targetRecipients: { userIds: ["user-pm-1"] },
      });

      const parseResult = NotificationEventEnvelopeSchema.safeParse(envelope);
      expect(parseResult.success).toBe(true);
    });

    it("translates meeting.scheduled correctly into a valid NotificationEventEnvelope", () => {
      const domainEvent = {
        eventId: "evt-meet-1",
        eventType: "meeting.scheduled" as const,
        organizationId: "org-1",
        entityId: "meet-777",
        entityType: "MEETING" as const,
        actorId: "user-host-1",
        title: "Product Roadmap Sync",
        startTime: "2026-09-22T10:00:00.000Z",
        endTime: "2026-09-22T11:00:00.000Z",
        location: "Zoom",
        meetingLink: "https://zoom.us/j/123456",
        leadId: null,
        dealId: null,
        contactId: null,
        timestamp: "2026-09-21T12:00:00.000Z",
      };

      const envelope = translateDomainEventToNotificationEnvelope(domainEvent);
      expect(envelope).not.toBeNull();
      expect(envelope).toMatchObject({
        eventId: "evt-meet-1",
        organizationId: "org-1",
        eventType: "MEETING.SCHEDULED",
        aggregateType: "MEETING",
        aggregateId: "meet-777",
        idempotencyKey: "org-1:meeting_scheduled:meet-777",
        actor: { id: "user-host-1" },
        priority: "normal",
        deepLink: "/meetings/meet-777",
      });

      const parseResult = NotificationEventEnvelopeSchema.safeParse(envelope);
      expect(parseResult.success).toBe(true);
    });
  });

  describe("2. Deterministic Idempotency Key Generation", () => {
    it("generates stable business idempotency keys across separate publish retries with different eventIds", () => {
      const eventFirstAttempt = {
        eventId: "uuid-attempt-1",
        eventType: "task.completed" as const,
        organizationId: "org-1",
        entityId: "task-100",
        entityType: "TASK" as const,
        title: "Task Title",
        status: "DONE" as const,
        timestamp: "2026-09-21T12:00:00.000Z",
      };

      const eventRetryAttempt = {
        eventId: "uuid-attempt-2-new-random",
        eventType: "task.completed" as const,
        organizationId: "org-1",
        entityId: "task-100",
        entityType: "TASK" as const,
        title: "Task Title",
        status: "DONE" as const,
        timestamp: "2026-09-21T12:01:00.000Z",
      };

      const envelope1 = translateDomainEventToNotificationEnvelope(eventFirstAttempt);
      const envelope2 = translateDomainEventToNotificationEnvelope(eventRetryAttempt);

      expect(envelope1?.idempotencyKey).toBe("org-1:task_completed:task-100");
      expect(envelope2?.idempotencyKey).toBe("org-1:task_completed:task-100");
      expect(envelope1?.idempotencyKey).toBe(envelope2?.idempotencyKey);
    });
  });

  describe("3. Ingestion Call and Event Filtering", () => {
    it("calls ingestNotificationEvent with expected envelope when published via DomainEventService", async () => {
      registerDomainEventBridge();

      await DomainEventService.publish({
        eventType: "task.completed",
        entityType: "TASK",
        organizationId: "org-alpha",
        entityId: "task-999",
        title: "Complete integration",
        status: "DONE",
        actorId: "actor-1",
        assignedToId: "assignee-2",
      });

      expect(eventIngestionModule.ingestNotificationEvent).toHaveBeenCalledTimes(1);
      const [calledEnvelope] = (eventIngestionModule.ingestNotificationEvent as jest.Mock).mock.calls[0];
      expect(calledEnvelope).toMatchObject({
        organizationId: "org-alpha",
        eventType: "TASK.COMPLETED",
        aggregateType: "TASK",
        aggregateId: "task-999",
        idempotencyKey: "org-alpha:task_completed:task-999",
      });
    });

    it("ignores unsupported domain events without calling ingestion", async () => {
      registerDomainEventBridge();

      // task.assigned is deliberately not bridged yet
      await DomainEventService.publish({
        eventType: "task.assigned",
        entityType: "TASK",
        organizationId: "org-alpha",
        entityId: "task-999",
        title: "Assigned Task",
        assignedToId: "user-new",
      });

      // follow_up.scheduled is not in the first slice
      await DomainEventService.publish({
        eventType: "follow_up.scheduled",
        entityType: "FOLLOW_UP",
        organizationId: "org-alpha",
        entityId: "fu-1",
        leadId: "lead-1",
      });

      expect(eventIngestionModule.ingestNotificationEvent).not.toHaveBeenCalled();
    });
  });

  describe("4. Error Handling and Non-Blocking Semantics", () => {
    it("handles ingestion failure without throwing to the publisher", async () => {
      registerDomainEventBridge();
      (eventIngestionModule.ingestNotificationEvent as jest.Mock).mockResolvedValueOnce({
        success: false,
        eventId: "evt-failed",
        idempotent: false,
        error: "Database constraint failure",
      });

      // Publisher must not throw
      const published = await DomainEventService.publish({
        eventType: "task.completed",
        entityType: "TASK",
        organizationId: "org-1",
        entityId: "task-1",
        title: "Complete Task",
        status: "DONE",
      });

      expect(published).toBeDefined();
      expect(published.eventType).toBe("task.completed");
      expect(eventIngestionModule.ingestNotificationEvent).toHaveBeenCalledTimes(1);
    });

    it("handles unexpected rejection in ingestion without throwing to the publisher", async () => {
      registerDomainEventBridge();
      (eventIngestionModule.ingestNotificationEvent as jest.Mock).mockRejectedValueOnce(
        new Error("Fatal connection error")
      );

      // Publisher must still resolve cleanly
      await expect(
        DomainEventService.publish({
          eventType: "meeting.scheduled",
          entityType: "MEETING",
          organizationId: "org-1",
          entityId: "meet-1",
          title: "Meeting Title",
          startTime: "2026-09-22T10:00:00.000Z",
          endTime: "2026-09-22T11:00:00.000Z",
        })
      ).resolves.toBeDefined();

      expect(eventIngestionModule.ingestNotificationEvent).toHaveBeenCalledTimes(1);
    });
  });

  describe("5. Idempotent Registration Lifecycle", () => {
    it("does not register duplicate subscribers on repeated registerDomainEventBridge calls", async () => {
      expect(isDomainEventBridgeRegistered()).toBe(false);

      const unregister1 = registerDomainEventBridge();
      expect(isDomainEventBridgeRegistered()).toBe(true);

      const unregister2 = registerDomainEventBridge();
      expect(isDomainEventBridgeRegistered()).toBe(true);

      // Publish an event; verify it is ingested only once
      await DomainEventService.publish({
        eventType: "task.completed",
        entityType: "TASK",
        organizationId: "org-1",
        entityId: "task-single",
        title: "Single invocation",
        status: "DONE",
      });

      expect(eventIngestionModule.ingestNotificationEvent).toHaveBeenCalledTimes(1);

      unregister1();
      expect(isDomainEventBridgeRegistered()).toBe(false);
    });
  });
});
