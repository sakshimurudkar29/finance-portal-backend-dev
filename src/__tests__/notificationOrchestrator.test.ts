const mockPrisma: any = {
  notification: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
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

    it("aggregates high-frequency messages using groupKey", async () => {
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
    });
  });

  describe("7. Socket.IO Realtime Dispatch", () => {
    it("emits socket events to recipient and org room only after persistence", async () => {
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

      // Verify Socket.IO dispatch
      expect(mockIo.to).toHaveBeenCalledWith("user:user-target");
      expect(mockIo.to).toHaveBeenCalledWith("org:org-1");
      expect(mockIo.emit).toHaveBeenCalledWith("notification.created", expect.anything());
    });
  });
});
