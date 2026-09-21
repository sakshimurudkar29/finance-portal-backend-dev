const mockPrisma: any = {
  notification: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  notificationEvent: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  notificationRule: {
    findMany: jest.fn(),
  },
  notificationPreference: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  notificationDelivery: {
    create: jest.fn(),
  },
  lead: {
    findFirst: jest.fn(),
  },
  task: {
    findFirst: jest.fn(),
  },
  deal: {
    findFirst: jest.fn(),
  },
  user: {
    findMany: jest.fn(),
  },
  campaign: {
    findFirst: jest.fn(),
  },
};

const mockIo = {
  to: jest.fn().mockReturnThis(),
  emit: jest.fn(),
};

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../lib/socket", () => ({ getIO: () => mockIo }));

import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { runNotificationOrchestrator } from "../services/notification/notificationOrchestrator.service";
import { resolveRecipients } from "../services/notification/pipeline/recipient.service";
import { evaluateRules } from "../services/notification/pipeline/rule.service";
import { resolvePriority } from "../services/notification/pipeline/priority.service";
import { evaluatePreferences } from "../services/notification/pipeline/preference.service";
import { evaluateDeduplication } from "../services/notification/pipeline/dedupe.service";
import { NotificationEventEnvelope } from "../contracts/notificationEvent.contract";

describe("Notification Decision Pipeline & Orchestrator", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIo.to.mockReturnThis();
    mockPrisma.task.findFirst.mockResolvedValue({ id: "task-99", status: "TODO" });
  });

  describe("1. Contract & Zod Validation", () => {
    it("rejects an invalid event envelope missing required fields", async () => {
      const invalidEvent = {
        eventId: "evt-1",
        // missing eventType, aggregateType, aggregateId, idempotencyKey
      };

      const response = await ingestNotificationEvent(invalidEvent);
      expect(response.success).toBe(false);
      expect(response.error).toContain("Validation Error");
    });

    it("accepts a valid event envelope and triggers processing", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue(null);
      mockPrisma.notificationEvent.create.mockResolvedValue({ id: "db-evt-1" });
      mockPrisma.notificationEvent.update.mockResolvedValue({ id: "db-evt-1", status: "PROCESSED" });
      mockPrisma.lead.findFirst.mockResolvedValue({ assignedToId: "user-rep" });
      mockPrisma.user.findMany.mockResolvedValue([{ id: "user-rep", email: "rep@zyoris.com" }]);
      mockPrisma.notificationRule.findMany.mockResolvedValue([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
      mockPrisma.notification.findFirst.mockResolvedValue(null);
      mockPrisma.notification.create.mockResolvedValue({
        id: "notif-1",
        organizationId: "org-1",
        userId: "user-rep",
        title: "Lead assigned to you",
      });

      const validEvent: NotificationEventEnvelope = {
        eventId: "evt-100",
        organizationId: "org-1",
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-42",
        idempotencyKey: "lead-42:assigned:1",
        actor: { id: "user-manager", name: "Manager Bob" },
        payload: { leadName: "Acme Corp" },
        timestamp: new Date(),
      };

      const response = await ingestNotificationEvent(validEvent);
      expect(response.success).toBe(true);
      expect(response.idempotent).toBe(false);
      expect(response.result?.status).toBe("PROCESSED");
      expect(response.result?.notificationsCreated).toHaveLength(1);
    });
  });

  describe("2. Idempotency Guard", () => {
    it("returns idempotent response and skips duplicate processing when event was already processed", async () => {
      mockPrisma.notificationEvent.findFirst.mockResolvedValue({
        eventId: "evt-existing",
        organizationId: "org-1",
        idempotencyKey: "idem-key-1",
        status: "PROCESSED",
      });

      const duplicateEvent: NotificationEventEnvelope = {
        eventId: "evt-existing",
        organizationId: "org-1",
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        idempotencyKey: "idem-key-1",
        payload: {},
        timestamp: new Date(),
      };

      const response = await ingestNotificationEvent(duplicateEvent);
      expect(response.success).toBe(true);
      expect(response.idempotent).toBe(true);
      expect(response.result?.status).toBe("SKIPPED_DUPLICATE");
      expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    });
  });

  describe("3. Recipient Resolution & Workspace Security", () => {
    it("strictly isolates recipients to users verified within the same organization", async () => {
      // User belongs to org-1, another user belongs to org-2
      mockPrisma.user.findMany.mockImplementation(({ where }: any) => {
        if (where.organizationId === "org-1") {
          return [{ id: "user-org1", email: "user@org1.com", name: "Org1 User" }];
        }
        return [];
      });

      const event: NotificationEventEnvelope = {
        eventId: "evt-rec-1",
        organizationId: "org-1",
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        idempotencyKey: "key-1",
        targetRecipients: { userIds: ["user-org1", "user-org2"] },
        payload: {},
        timestamp: new Date(),
      };

      const recipients = await resolveRecipients(event);
      expect(recipients).toHaveLength(1);
      expect(recipients[0].userId).toBe("user-org1");
    });
  });

  describe("4. Rule Service & Self-Action Suppression", () => {
    it("suppresses notification when actor is the recipient (self-action rule)", async () => {
      mockPrisma.notificationRule.findMany.mockResolvedValue([]);

      const event: NotificationEventEnvelope = {
        eventId: "evt-self-1",
        organizationId: "org-1",
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        idempotencyKey: "key-self",
        actor: { id: "user-actor", name: "Actor User" },
        payload: {},
        timestamp: new Date(),
      };

      const recipients = [{ userId: "user-actor", email: "actor@zyoris.com" }];
      const ruleResult = await evaluateRules(event, recipients);

      expect(ruleResult.allowedRecipients).toHaveLength(0);
      expect(ruleResult.suppressedRecipients).toHaveLength(1);
      expect(ruleResult.suppressedRecipients[0].reason).toContain("Self-action rule");
    });

    it("allows notification when actor is different from recipient", async () => {
      mockPrisma.notificationRule.findMany.mockResolvedValue([]);

      const event: NotificationEventEnvelope = {
        eventId: "evt-diff-1",
        organizationId: "org-1",
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        idempotencyKey: "key-diff",
        actor: { id: "user-manager", name: "Manager" },
        payload: {},
        timestamp: new Date(),
      };

      const recipients = [{ userId: "user-rep", email: "rep@zyoris.com" }];
      const ruleResult = await evaluateRules(event, recipients);

      expect(ruleResult.allowedRecipients).toHaveLength(1);
      expect(ruleResult.suppressedRecipients).toHaveLength(0);
    });
  });

  describe("5. Priority & Preference Service", () => {
    it("assigns critical priority to PAYMENT.FAILED events", () => {
      const event: NotificationEventEnvelope = {
        eventId: "evt-pay-1",
        organizationId: "org-1",
        eventType: "PAYMENT.FAILED",
        aggregateType: "PAYMENT",
        aggregateId: "pay-1",
        idempotencyKey: "pay-key",
        payload: {},
        timestamp: new Date(),
      };

      const priority = resolvePriority(event);
      expect(priority.priority).toBe("critical");
      expect(priority.bypassQuietHours).toBe(true);
      expect(priority.requiresSound).toBe(true);
    });

    it("suppresses recipient when all channels are disabled in preferences", async () => {
      mockPrisma.notificationPreference.findUnique.mockResolvedValue({
        channels: { inApp: false, email: false, push: false, whatsapp: false },
      });

      const event: NotificationEventEnvelope = {
        eventId: "evt-pref-1",
        organizationId: "org-1",
        eventType: "LEAD.ASSIGNED",
        aggregateType: "LEAD",
        aggregateId: "lead-1",
        idempotencyKey: "pref-key",
        payload: {},
        timestamp: new Date(),
      };

      const recipients = [{ userId: "user-rep", email: "rep@zyoris.com" }];
      const plans = await evaluatePreferences(event, recipients, {
        priority: "normal",
        requiresSound: false,
        bypassQuietHours: false,
      });

      expect(plans[0].suppressed).toBe(true);
      expect(plans[0].activeChannels).toHaveLength(0);
    });
  });

  describe("6. Deduplication & Grouping", () => {
    it("identifies rapid duplicates within the sliding window", async () => {
      mockPrisma.notification.findFirst.mockResolvedValue({
        id: "notif-recent",
        dedupKey: "some-key",
      });

      const event: NotificationEventEnvelope = {
        eventId: "evt-dup-1",
        organizationId: "org-1",
        eventType: "TASK.ASSIGNED",
        aggregateType: "TASK",
        aggregateId: "task-1",
        idempotencyKey: "dup-key",
        payload: {},
        timestamp: new Date(),
      };

      const dedupe = await evaluateDeduplication(event, "user-rep");
      expect(dedupe.isDuplicate).toBe(true);
      expect(dedupe.existingNotificationId).toBe("notif-recent");
    });

    it("aggregates high-frequency messages using groupKey within window", async () => {
      mockPrisma.notification.findFirst.mockResolvedValue({
        id: "grouped-notif-1",
        title: "WhatsApp message",
        metadata: { count: 3 },
      });

      const event: NotificationEventEnvelope = {
        eventId: "evt-group-1",
        organizationId: "org-1",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "chat-100",
        groupKey: "chat_conv_100",
        idempotencyKey: "msg-4",
        payload: {},
        timestamp: new Date(),
      };

      const dedupe = await evaluateDeduplication(event, "user-rep");
      expect(dedupe.isDuplicate).toBe(false);
      expect(dedupe.isAggregation).toBe(true);
      expect(dedupe.aggregatedCount).toBe(4);

      // Verify the query required read: false, archivedAt: null, dismissedAt: null, and createdAt gte window cutoff
      expect(mockPrisma.notification.findFirst).toHaveBeenCalledWith({
        where: {
          organizationId: "org-1",
          userId: "user-rep",
          groupKey: "chat_conv_100",
          read: false,
          archivedAt: null,
          dismissedAt: null,
          createdAt: { gte: expect.any(Date) },
        },
        orderBy: { createdAt: "desc" },
      });
    });

    it("does not aggregate when existing grouped notification is outside aggregation window", async () => {
      // findFirst returns null because existing record is older than the 2-hour window
      mockPrisma.notification.findFirst.mockResolvedValue(null);

      const event: NotificationEventEnvelope = {
        eventId: "evt-group-old",
        organizationId: "org-1",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "chat-100",
        groupKey: "chat_conv_100",
        idempotencyKey: "msg-new-window",
        payload: {},
        timestamp: new Date(),
      };

      const dedupe = await evaluateDeduplication(event, "user-rep");
      expect(dedupe.isAggregation).toBe(false);
      expect(dedupe.isDuplicate).toBe(false);
    });

    it("does not aggregate into a dismissed notification (dismissedAt != null)", async () => {
      // findFirst returns null because dismissed notifications are excluded by dismissedAt: null
      mockPrisma.notification.findFirst.mockResolvedValue(null);

      const event: NotificationEventEnvelope = {
        eventId: "evt-group-dismissed",
        organizationId: "org-1",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "chat-100",
        groupKey: "chat_conv_100",
        idempotencyKey: "msg-post-dismiss",
        payload: {},
        timestamp: new Date(),
      };

      const dedupe = await evaluateDeduplication(event, "user-rep");
      expect(dedupe.isAggregation).toBe(false);
    });

    it("orchestrator preserves existing metadata, increments count, and caps history items at 5", async () => {
      const existingItems = [
        { message: "First message", actorName: "Alice", timestamp: "2026-09-21T10:00:00.000Z" },
        { message: "Second message", actorName: "Alice", timestamp: "2026-09-21T10:05:00.000Z" },
      ];

      const existingRecord = {
        id: "notif-agg-1",
        organizationId: "org-1",
        userId: "user-target",
        title: "WhatsApp message from Alice (2)",
        message: "Second message",
        createdAt: new Date("2026-09-21T10:00:00.000Z"),
        metadata: {
          count: 2,
          customPreservedField: "important-value",
          items: existingItems,
        },
      };

      mockPrisma.notificationRule.findMany.mockResolvedValue([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
      // First findFirst for dedupeCheck
      mockPrisma.notification.findFirst
        .mockResolvedValueOnce(existingRecord) // evaluateDeduplication
        .mockResolvedValueOnce(existingRecord); // orchestrator live read

      mockPrisma.notification.updateMany.mockResolvedValue({ count: 1 });

      const event: NotificationEventEnvelope = {
        eventId: "evt-msg-3",
        organizationId: "org-1",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "conv-1",
        groupKey: "chat_conv_1",
        idempotencyKey: "msg-3-key",
        targetRecipients: { userIds: ["user-target"] },
        actor: { id: "alice-id", name: "Alice" },
        payload: { messagePreview: "Third message from Alice" },
        timestamp: new Date(),
      };

      const result = await runNotificationOrchestrator(event);
      expect(result.status).toBe("PROCESSED");
      expect(result.recipientCount).toBe(1);

      expect(mockPrisma.notification.updateMany).toHaveBeenCalledWith({
        where: {
          id: "notif-agg-1",
          title: "WhatsApp message from Alice (2)",
          read: false,
          dismissedAt: null,
          archivedAt: null,
        },
        data: expect.objectContaining({
          title: "WhatsApp message from Alice (3)",
          message: "Third message from Alice",
          metadata: expect.objectContaining({
            count: 3,
            customPreservedField: "important-value",
            lastMessageAt: expect.any(String),
            items: expect.arrayContaining([
              expect.objectContaining({ message: "First message" }),
              expect.objectContaining({ message: "Second message" }),
              expect.objectContaining({ message: "Third message from Alice", actorName: "Alice" }),
            ]),
          }),
        }),
      });

      const calledData = mockPrisma.notification.updateMany.mock.calls[0][0].data;
      expect(calledData.metadata.items).toHaveLength(3);
    });

    it("caps history items at 5 when exceeding threshold", async () => {
      const fiveItems = [
        { message: "Msg 1", actorName: "Alice", timestamp: "2026-09-21T10:01:00.000Z" },
        { message: "Msg 2", actorName: "Alice", timestamp: "2026-09-21T10:02:00.000Z" },
        { message: "Msg 3", actorName: "Alice", timestamp: "2026-09-21T10:03:00.000Z" },
        { message: "Msg 4", actorName: "Alice", timestamp: "2026-09-21T10:04:00.000Z" },
        { message: "Msg 5", actorName: "Alice", timestamp: "2026-09-21T10:05:00.000Z" },
      ];

      const existingRecord = {
        id: "notif-agg-overflow",
        organizationId: "org-1",
        userId: "user-target",
        title: "WhatsApp message from Alice (5)",
        message: "Msg 5",
        createdAt: new Date("2026-09-21T10:00:00.000Z"),
        metadata: {
          count: 5,
          items: fiveItems,
        },
      };

      mockPrisma.notificationRule.findMany.mockResolvedValue([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
      mockPrisma.notification.findFirst
        .mockResolvedValueOnce(existingRecord) // evaluateDeduplication
        .mockResolvedValueOnce(existingRecord); // orchestrator live read
      mockPrisma.notification.updateMany.mockResolvedValue({ count: 1 });

      const event: NotificationEventEnvelope = {
        eventId: "evt-msg-6",
        organizationId: "org-1",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "conv-1",
        groupKey: "chat_conv_1",
        idempotencyKey: "msg-6-key",
        targetRecipients: { userIds: ["user-target"] },
        actor: { id: "alice-id", name: "Alice" },
        payload: { messagePreview: "Msg 6" },
        timestamp: new Date(),
      };

      await runNotificationOrchestrator(event);

      const calledData = mockPrisma.notification.updateMany.mock.calls[0][0].data;
      expect(calledData.metadata.items).toHaveLength(5);
      // Oldest item ("Msg 1") should be dropped; newest item ("Msg 6") should be present
      expect(calledData.metadata.items[0].message).toBe("Msg 2");
      expect(calledData.metadata.items[4].message).toBe("Msg 6");
    });

    it("handles concurrent aggregation collisions using CAS retry", async () => {
      const initialRecord = {
        id: "notif-collision-1",
        organizationId: "org-1",
        userId: "user-target",
        title: "WhatsApp message from Alice (1)",
        message: "Initial",
        createdAt: new Date(),
        metadata: { count: 1, items: [{ message: "Initial", timestamp: "2026-09-21T10:00:00.000Z" }] },
      };

      const freshUpdatedByAnotherThread = {
        id: "notif-collision-1",
        organizationId: "org-1",
        userId: "user-target",
        title: "WhatsApp message from Alice (2)",
        message: "Concurrent msg",
        createdAt: new Date(),
        metadata: {
          count: 2,
          items: [
            { message: "Initial", timestamp: "2026-09-21T10:00:00.000Z" },
            { message: "Concurrent msg", timestamp: "2026-09-21T10:01:00.000Z" },
          ],
        },
      };

      mockPrisma.notificationRule.findMany.mockResolvedValue([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
      mockPrisma.notification.findFirst
        .mockResolvedValueOnce(initialRecord) // evaluateDeduplication
        .mockResolvedValueOnce(initialRecord) // orchestrator first read
        .mockResolvedValueOnce(freshUpdatedByAnotherThread); // orchestrator retry read after CAS collision

      // First CAS fails (count: 0) because another concurrent request updated the title to "... (2)"
      // Second CAS succeeds (count: 1) on the fresh title
      mockPrisma.notification.updateMany
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValueOnce({ count: 1 });

      const event: NotificationEventEnvelope = {
        eventId: "evt-concurrent",
        organizationId: "org-1",
        eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
        aggregateType: "COMMUNICATION",
        aggregateId: "conv-1",
        groupKey: "chat_conv_1",
        idempotencyKey: "concurrent-key",
        targetRecipients: { userIds: ["user-target"] },
        actor: { id: "alice-id", name: "Alice" },
        payload: { messagePreview: "My message arriving concurrently" },
        timestamp: new Date(),
      };

      const result = await runNotificationOrchestrator(event);
      expect(result.status).toBe("PROCESSED");
      expect(result.recipientCount).toBe(1);

      // Verify updateMany was called twice (first attempt then retry)
      expect(mockPrisma.notification.updateMany).toHaveBeenCalledTimes(2);

      // Verify second attempt was called with fresh title guard and count: 3
      expect(mockPrisma.notification.updateMany).toHaveBeenNthCalledWith(2, {
        where: {
          id: "notif-collision-1",
          title: "WhatsApp message from Alice (2)",
          read: false,
          dismissedAt: null,
          archivedAt: null,
        },
        data: expect.objectContaining({
          title: "WhatsApp message from Alice (3)",
          message: "My message arriving concurrently",
          metadata: expect.objectContaining({ count: 3 }),
        }),
      });
    });
  });

  describe("7. Socket.IO Realtime Dispatch", () => {
    it("emits socket events strictly to user room without duplicate org-room emission for user-targeted events", async () => {
      mockPrisma.notificationRule.findMany.mockResolvedValue([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
      mockPrisma.notification.findFirst.mockResolvedValue(null);
      mockPrisma.notification.create.mockResolvedValue({
        id: "notif-persisted",
        organizationId: "org-1",
        userId: "user-target",
        title: "New task assigned",
      });

      const event: NotificationEventEnvelope = {
        eventId: "evt-dispatch-1",
        organizationId: "org-1",
        eventType: "TASK.ASSIGNED",
        aggregateType: "TASK",
        aggregateId: "task-99",
        idempotencyKey: "dispatch-key",
        targetRecipients: { userIds: ["user-target"] },
        actor: { id: "user-other", name: "Other User" },
        payload: { taskTitle: "Fix billing bug" },
        timestamp: new Date(),
      };

      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user-target", email: "target@zyoris.com" },
      ]);

      const result = await runNotificationOrchestrator(event);
      expect(result.status).toBe("PROCESSED");
      expect(result.notificationsCreated).toHaveLength(1);

      // Verify Socket.IO dispatch strictly targets the recipient's personal room
      expect(mockIo.to).toHaveBeenCalledWith("user:user-target");
      expect(mockIo.to).not.toHaveBeenCalledWith("org:org-1");
      expect(mockIo.emit).toHaveBeenCalledWith("notification.created", expect.anything());
      expect(mockIo.emit).toHaveBeenCalledWith("notification.count.updated", { userId: "user-target" });
    });

    it("emits distinct events to each recipient room for multi-user notifications without cross-org leakage", async () => {
      mockPrisma.notificationRule.findMany.mockResolvedValue([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValue(null);
      mockPrisma.notification.findFirst.mockResolvedValue(null);
      mockPrisma.campaign.findFirst.mockResolvedValue({ id: "camp-123", status: "ACTIVE" });
      mockPrisma.notification.create
        .mockResolvedValueOnce({
          id: "notif-user-a",
          organizationId: "org-1",
          userId: "user-a",
          title: "New campaign launched",
        })
        .mockResolvedValueOnce({
          id: "notif-user-b",
          organizationId: "org-1",
          userId: "user-b",
          title: "New campaign launched",
        });

      const event: NotificationEventEnvelope = {
        eventId: "evt-multi-1",
        organizationId: "org-1",
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
        aggregateType: "MARKETING",
        aggregateId: "camp-123",
        idempotencyKey: "multi-camp-key",
        targetRecipients: { userIds: ["user-a", "user-b"] },
        actor: { id: "user-creator", name: "Marketing Lead" },
        payload: { campaignName: "Summer Sale" },
        timestamp: new Date(),
      };

      mockPrisma.user.findMany.mockResolvedValue([
        { id: "user-a", email: "a@zyoris.com" },
        { id: "user-b", email: "b@zyoris.com" },
      ]);

      const result = await runNotificationOrchestrator(event);
      expect(result.status).toBe("PROCESSED");
      expect(result.notificationsCreated).toHaveLength(2);

      // Verify each user received an event in their own room
      expect(mockIo.to).toHaveBeenCalledWith("user:user-a");
      expect(mockIo.to).toHaveBeenCalledWith("user:user-b");
      // Verify no broadcast to organization room occurred
      expect(mockIo.to).not.toHaveBeenCalledWith("org:org-1");
    });
  });
});
