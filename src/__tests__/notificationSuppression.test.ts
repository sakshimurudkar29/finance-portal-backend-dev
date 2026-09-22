const mockPrisma: any = {
  notification: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  notificationEvent: {
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    upsert: jest.fn(),
  },
  notificationRule: {
    findMany: jest.fn(),
  },
  notificationPreference: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
  },
  notificationDelivery: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  task: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  leadFollowUp: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  meeting: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  projectMilestone: {
    findUnique: jest.fn(),
  },
  project: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  deal: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
  },
  user: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
  },
};

const mockSendEmail = jest.fn();

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../services/emailService", () => ({
  sendEmail: (...args: any[]) => mockSendEmail(...args),
}));
jest.mock("../shared/logger", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  validateNotificationSourceContext,
} from "../services/notification/pipeline/sourceValidation.service";
import { runNotificationOrchestrator } from "../services/notification/notificationOrchestrator.service";
import { ingestNotificationEvent, MAX_EVENT_AGE_MS } from "../services/notification/eventIngestion.service";
import {
  processNotificationDeliveries,
  MAX_DELIVERY_AGE_MS,
} from "../services/notification/deliveryWorker.service";
import { notificationMetrics } from "../services/notification/notificationMetrics.service";
import { NotificationEventEnvelope } from "../contracts/notificationEvent.contract";

describe("Notification Suppression & Context Re-check (Unit 4)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    notificationMetrics.reset();
  });

  describe("1. Task Source Re-check", () => {
    it("suppresses stale TASK.OVERDUE notification if the Task is already marked DONE", async () => {
      mockPrisma.task.findFirst.mockResolvedValueOnce({
        id: "task_1",
        status: "DONE",
        dueDate: new Date(Date.now() - 3600000), // 1 hr ago
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "TASK",
        aggregateId: "task_1",
        eventType: "TASK.OVERDUE",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("already marked DONE");
    });

    it("suppresses notification if the Task no longer exists in the organization", async () => {
      mockPrisma.task.findFirst.mockResolvedValueOnce(null);

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "TASK",
        aggregateId: "task_deleted",
        eventType: "TASK.ASSIGNED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist or does not belong to organization");
    });

    it("allows notification if the Task exists and remains valid (e.g. IN_PROGRESS)", async () => {
      mockPrisma.task.findFirst.mockResolvedValueOnce({
        id: "task_valid",
        status: "IN_PROGRESS",
        dueDate: new Date(Date.now() + 3600000),
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "TASK",
        aggregateId: "task_valid",
        eventType: "TASK.ASSIGNED",
      });

      expect(result.isValid).toBe(true);
    });

    it("orchestrator suppresses Notification and Delivery creation when Task is DONE on overdue alert", async () => {
      const event: NotificationEventEnvelope = {
        eventId: "evt_task_done_overdue",
        organizationId: "org_1",
        eventType: "TASK.OVERDUE",
        aggregateType: "TASK",
        aggregateId: "task_100",
        idempotencyKey: "idemp_task_100",
        targetRecipients: { userIds: ["user_1"] },
        payload: { title: "Overdue task", taskTitle: "Fix bug" },
        timestamp: new Date().toISOString(),
      };

      mockPrisma.user.findMany.mockResolvedValueOnce([
        { id: "user_1", email: "user1@company.com", name: "User One" },
      ]);
      mockPrisma.notificationRule.findMany.mockResolvedValueOnce([]);
      mockPrisma.notificationPreference.findUnique.mockResolvedValueOnce(null);

      // Task is DONE in DB
      mockPrisma.task.findFirst.mockResolvedValueOnce({
        id: "task_100",
        status: "DONE",
      });

      const result = await runNotificationOrchestrator(event);

      expect(result.status).toBe("PROCESSED");
      expect(result.reason).toContain("Suppressed by source context re-check");
      expect(result.notificationsCreated).toHaveLength(0);
      expect(mockPrisma.notification.create).not.toHaveBeenCalled();
      expect(mockPrisma.notificationDelivery.create).not.toHaveBeenCalled();
    });
  });

  describe("2. Follow-Up Source Re-check", () => {
    it("suppresses notification if source LeadFollowUp is already COMPLETED", async () => {
      mockPrisma.leadFollowUp.findFirst.mockResolvedValueOnce({
        id: "fu_completed",
        status: "COMPLETED",
        nextFollowUpAt: new Date(Date.now() - 3600000),
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "FOLLOW_UP",
        aggregateId: "fu_completed",
        eventType: "FOLLOW_UP.OVERDUE",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("already COMPLETED");
    });

    it("suppresses notification if source LeadFollowUp was deleted", async () => {
      mockPrisma.leadFollowUp.findFirst.mockResolvedValueOnce(null);

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "FOLLOW_UP",
        aggregateId: "fu_deleted",
        eventType: "FOLLOW_UP.SCHEDULED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist or does not belong to organization");
    });

    it("allows notification if source LeadFollowUp is PENDING/SCHEDULED and valid", async () => {
      mockPrisma.leadFollowUp.findFirst.mockResolvedValueOnce({
        id: "fu_scheduled",
        status: "SCHEDULED",
        nextFollowUpAt: new Date(Date.now() + 86400000),
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "FOLLOW_UP",
        aggregateId: "fu_scheduled",
        eventType: "FOLLOW_UP.SCHEDULED",
      });

      expect(result.isValid).toBe(true);
    });
  });

  describe("3. Meeting Source Re-check", () => {
    it("suppresses notification if Meeting does not exist", async () => {
      mockPrisma.meeting.findFirst.mockResolvedValueOnce(null);

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "MEETING",
        aggregateId: "meet_deleted",
        eventType: "MEETING.SCHEDULED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist or does not belong to organization");
    });

    it("suppresses scheduling notification if Meeting endTime has already passed", async () => {
      mockPrisma.meeting.findFirst.mockResolvedValueOnce({
        id: "meet_past",
        startTime: new Date(Date.now() - 7200000),
        endTime: new Date(Date.now() - 3600000), // Ended 1 hr ago
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "MEETING",
        aggregateId: "meet_past",
        eventType: "MEETING.SCHEDULED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("has already ended");
    });

    it("allows notification if Meeting is upcoming and valid", async () => {
      mockPrisma.meeting.findFirst.mockResolvedValueOnce({
        id: "meet_valid",
        startTime: new Date(Date.now() + 3600000),
        endTime: new Date(Date.now() + 7200000),
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "MEETING",
        aggregateId: "meet_valid",
        eventType: "MEETING.SCHEDULED",
      });

      expect(result.isValid).toBe(true);
    });
  });

  describe("4. Project Milestone Source Re-check", () => {
    it("suppresses notification if ProjectMilestone does not exist", async () => {
      mockPrisma.projectMilestone.findUnique.mockResolvedValueOnce(null);

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "PROJECT",
        aggregateId: "ms_deleted",
        eventType: "PROJECT.MILESTONE_CREATED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist");
    });

    it("suppresses notification if parent Project organization does not match event organizationId", async () => {
      mockPrisma.projectMilestone.findUnique.mockResolvedValueOnce({
        id: "ms_wrong_org",
        project: { id: "proj_1", organizationId: "org_DIFFERENT" },
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "PROJECT",
        aggregateId: "ms_wrong_org",
        eventType: "PROJECT.MILESTONE_CREATED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("organization mismatch");
    });

    it("allows notification if ProjectMilestone and parent Project match organization", async () => {
      mockPrisma.projectMilestone.findUnique.mockResolvedValueOnce({
        id: "ms_valid",
        project: { id: "proj_1", organizationId: "org_1" },
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "PROJECT",
        aggregateId: "ms_valid",
        eventType: "PROJECT.MILESTONE_CREATED",
      });

      expect(result.isValid).toBe(true);
    });
  });

  describe("5. Deal Source Re-check", () => {
    it("suppresses notification if Deal does not exist", async () => {
      mockPrisma.deal.findFirst.mockResolvedValueOnce(null);

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "DEAL",
        aggregateId: "deal_deleted",
        eventType: "DEAL.STAGE_CHANGED",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("does not exist or does not belong to organization");
    });

    it("suppresses DEAL.WON or DEAL.STAGE_CHANGED if Deal is currently marked LOST or DEAD", async () => {
      mockPrisma.deal.findFirst.mockResolvedValueOnce({
        id: "deal_lost",
        stage: "LOST",
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "DEAL",
        aggregateId: "deal_lost",
        eventType: "DEAL.WON",
      });

      expect(result.isValid).toBe(false);
      expect(result.reason).toContain("currently in stage LOST");
    });

    it("does NOT suppress DEAL.LOST event when the Deal is currently in LOST stage", async () => {
      mockPrisma.deal.findFirst.mockResolvedValueOnce({
        id: "deal_lost_event",
        stage: "LOST",
      });

      const result = await validateNotificationSourceContext({
        organizationId: "org_1",
        aggregateType: "DEAL",
        aggregateId: "deal_lost_event",
        eventType: "DEAL.LOST",
      });

      expect(result.isValid).toBe(true);
    });
  });

  describe("6. Delivery Worker Dismissal and Archive Guard", () => {
    it("suppresses external EMAIL delivery if parent Notification was dismissed prior to worker execution", async () => {
      const mockCandidate = {
        id: "del_dismissed",
        notificationId: "notif_dismissed",
        channel: "EMAIL",
        status: "PENDING",
        createdAt: new Date(),
        attempts: 0,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") return [mockCandidate];
        return [];
      });
      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: {
          id: "notif_dismissed",
          userId: "user_1",
          title: "Dismissed Alert",
          dismissedAt: new Date(), // User dismissed in UI
          archivedAt: null,
          user: { email: "alex@company.com" },
        },
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(mockSendEmail).not.toHaveBeenCalled();

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_dismissed" },
        data: {
          status: "FAILED",
          error: "Suppressed: Notification was dismissed prior to delivery",
        },
      });
      expect(notificationMetrics.getMetrics().deliveries.permanentFailed).toBe(1);
    });

    it("suppresses external EMAIL delivery if parent Notification was archived prior to worker execution", async () => {
      const mockCandidate = {
        id: "del_archived",
        notificationId: "notif_archived",
        channel: "EMAIL",
        status: "PENDING",
        createdAt: new Date(),
        attempts: 0,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") return [mockCandidate];
        return [];
      });
      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: {
          id: "notif_archived",
          userId: "user_1",
          title: "Archived Alert",
          dismissedAt: null,
          archivedAt: new Date(), // User archived in UI
          user: { email: "alex@company.com" },
        },
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(mockSendEmail).not.toHaveBeenCalled();

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_archived" },
        data: {
          status: "FAILED",
          error: "Suppressed: Notification was archived prior to delivery",
        },
      });
    });

    it("suppresses external delivery if source Task was completed before delivery worker execution", async () => {
      const mockCandidate = {
        id: "del_task_completed_race",
        notificationId: "notif_task_late",
        channel: "EMAIL",
        status: "PENDING",
        createdAt: new Date(),
        attempts: 0,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") return [mockCandidate];
        return [];
      });
      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: {
          id: "notif_task_late",
          organizationId: "org_1",
          category: "TASK",
          entityId: "task_race_done",
          action: "TASK.OVERDUE",
          dismissedAt: null,
          archivedAt: null,
          user: { email: "owner@company.com" },
        },
      });

      // Task is now DONE
      mockPrisma.task.findFirst.mockResolvedValueOnce({
        id: "task_race_done",
        status: "DONE",
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(mockSendEmail).not.toHaveBeenCalled();

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_task_completed_race" },
        data: {
          status: "FAILED",
          error: expect.stringContaining("Suppressed at delivery: Source Task (task_race_done) is already marked DONE"),
        },
      });
    });
  });

  describe("7. Freshness Cutoff & Stale Event / Delivery Protection", () => {
    it("suppresses incoming NotificationEvent when timestamp is older than MAX_EVENT_AGE_MS (24 hours)", async () => {
      const staleTimestamp = new Date(Date.now() - (MAX_EVENT_AGE_MS + 3600000)).toISOString(); // 25 hours ago

      const rawEvent = {
        eventId: "evt_stale_25h",
        organizationId: "org_1",
        eventType: "TASK.ASSIGNED",
        aggregateType: "TASK",
        aggregateId: "task_old",
        idempotencyKey: "idemp_stale_25h",
        timestamp: staleTimestamp,
        payload: { message: "Old task assignment" },
      };

      const response = await ingestNotificationEvent(rawEvent);

      expect(response.success).toBe(true);
      expect(response.idempotent).toBe(true);
      expect(response.result?.status).toBe("SKIPPED_STALE");
      expect(response.result?.reason).toContain("older than 24 hours");
      expect(mockPrisma.notification.create).not.toHaveBeenCalled();
    });

    it("suppresses pending delivery when delivery record is older than MAX_DELIVERY_AGE_MS (24 hours)", async () => {
      const staleCreatedAt = new Date(Date.now() - (MAX_DELIVERY_AGE_MS + 3600000)); // 25 hours old

      const mockCandidate = {
        id: "del_ancient",
        channel: "EMAIL",
        status: "PENDING",
        createdAt: staleCreatedAt,
        attempts: 0,
      };

      mockPrisma.notificationDelivery.findMany.mockImplementation(async (args: any) => {
        if (args?.where?.status === "PENDING") return [mockCandidate];
        return [];
      });
      mockPrisma.notificationDelivery.updateMany.mockResolvedValueOnce({ count: 1 });
      mockPrisma.notificationDelivery.findUnique.mockResolvedValueOnce({
        ...mockCandidate,
        attempts: 1,
        notification: {
          id: "notif_ancient",
          title: "Ancient Alert",
          user: { email: "ancient@company.com" },
        },
      });

      const result = await processNotificationDeliveries();

      expect(result.processed).toBe(1);
      expect(result.failed).toBe(1);
      expect(mockSendEmail).not.toHaveBeenCalled();

      expect(mockPrisma.notificationDelivery.update).toHaveBeenCalledWith({
        where: { id: "del_ancient" },
        data: {
          status: "FAILED",
          error: "Terminal failure: Delivery record expired before dispatch (older than 24 hours)",
        },
      });
      expect(notificationMetrics.getMetrics().deliveries.terminalFailed).toBe(1);
    });
  });
});
