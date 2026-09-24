import express from "express";
import request from "supertest";

// Mock socket
const mockEmit = jest.fn();
const mockTo = jest.fn().mockReturnValue({ emit: mockEmit });
jest.mock("../lib/socket", () => ({
  getIO: () => ({
    to: mockTo,
    emit: mockEmit,
  }),
}));

// Mock prisma
const mockPrisma: any = {
  notification: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
    groupBy: jest.fn(),
  },
  notificationPreference: {
    findMany: jest.fn(),
    upsert: jest.fn(),
  },
  userSetting: {
    findUnique: jest.fn(),
    upsert: jest.fn(),
  },
  notificationRule: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
  auditLog: {
    create: jest.fn().mockResolvedValue({ id: "audit-1" }),
  },
};

jest.mock("../lib/prisma", () => ({
  prisma: mockPrisma,
}));

// Mock AuditEventService
jest.mock("../services/auditEvent.service", () => ({
  AuditEventService: {
    record: jest.fn().mockResolvedValue({ id: "audit-1" }),
  },
}));

import { notificationRouter } from "../routes/notification";
import { notificationRuleRouter } from "../routes/notificationRule";
import { AuditEventService } from "../services/auditEvent.service";
import { notificationMetrics } from "../services/notification/notificationMetrics.service";

// Set up test express app
const app = express();
app.use(express.json());

// Mock auth middleware injecting authenticated user
app.use((req, _res, next) => {
  (req as any).user = {
    userId: "user-test-1",
    organizationId: "org-test-1",
    role: "ADMIN",
  };
  next();
});

app.use("/api/notifications", notificationRouter);
app.use("/api/notification-rules", notificationRuleRouter);

// Error handler
app.use((err: any, _req: any, res: any, _next: any) => {
  const status = err.statusCode || err.status || 500;
  res.status(status).json({
    status: "error",
    message: err.message || "Internal server error",
  });
});

describe("Notification API + Realtime System", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTo.mockReturnValue({ emit: mockEmit });
    notificationMetrics.reset();
  });

  describe("1. Notification Feed (GET /api/notifications)", () => {
    it("returns notifications and excludes snoozed/dismissed by default", async () => {
      const mockList = [
        {
          id: "notif-1",
          userId: "user-test-1",
          organizationId: "org-test-1",
          title: "New Lead Assigned",
          message: "Lead Alex was assigned to you",
          type: "INFO",
          priority: "normal",
          read: false,
          metadata: null,
          archivedAt: null,
          createdAt: new Date(),
        },
      ];

      mockPrisma.notification.findMany.mockResolvedValue(mockList);
      mockPrisma.notification.count.mockResolvedValue(1);

      const res = await request(app).get("/api/notifications");

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.unreadCount).toBe(1);
      expect(res.body.pagination.hasNext).toBe(false);

      // Verify Prisma query filtered by user, org, and archivedAt
      const findArgs = mockPrisma.notification.findMany.mock.calls[0][0];
      expect(findArgs.where.AND).toEqual(
        expect.arrayContaining([
          { userId: "user-test-1", organizationId: "org-test-1" },
          { archivedAt: null },
        ])
      );
    });

    it("handles GET /api/notifications?limit=20&offset=0 correctly with offset pagination", async () => {
      mockPrisma.notification.findMany.mockResolvedValue([]);
      mockPrisma.notification.count.mockResolvedValue(0);

      const res = await request(app).get("/api/notifications?limit=20&offset=0");

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.unreadCount).toBe(0);
      expect(res.body.pagination.limit).toBe(20);
      expect(res.body.pagination.offset).toBe(0);
      expect(res.body.pagination.total).toBe(0);

      const findArgs = mockPrisma.notification.findMany.mock.calls[0][0];
      expect(findArgs.take).toBe(20);
      expect(findArgs.skip).toBe(0);
    });

    it("correctly handles zero notifications for a valid user", async () => {
      mockPrisma.notification.findMany.mockResolvedValue([]);
      mockPrisma.notification.count.mockResolvedValue(0);

      const res = await request(app).get("/api/notifications");

      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.unreadCount).toBe(0);
      expect(res.body.total).toBe(0);
    });

    it("filters out snoozed and dismissed notifications in-memory when not requested", async () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 600000).toISOString();
      const mockList = [
        {
          id: "notif-active",
          userId: "user-test-1",
          organizationId: "org-test-1",
          metadata: {},
          archivedAt: null,
          createdAt: new Date(),
        },
        {
          id: "notif-dismissed",
          userId: "user-test-1",
          organizationId: "org-test-1",
          metadata: { dismissedAt: new Date().toISOString() },
          archivedAt: null,
          createdAt: new Date(),
        },
        {
          id: "notif-snoozed",
          userId: "user-test-1",
          organizationId: "org-test-1",
          metadata: { snoozedUntil: futureDate },
          archivedAt: null,
          createdAt: new Date(),
        },
      ];

      mockPrisma.notification.findMany.mockResolvedValue(mockList);
      mockPrisma.notification.count.mockResolvedValue(3);

      const res = await request(app).get("/api/notifications");

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe("notif-active");
    });

    it("includes snoozed and dismissed notifications when explicit query flags are set", async () => {
      const now = new Date();
      const futureDate = new Date(now.getTime() + 600000).toISOString();
      const mockList = [
        {
          id: "notif-active",
          userId: "user-test-1",
          organizationId: "org-test-1",
          metadata: {},
          archivedAt: null,
          createdAt: new Date(),
        },
        {
          id: "notif-dismissed",
          userId: "user-test-1",
          organizationId: "org-test-1",
          metadata: { dismissedAt: new Date().toISOString() },
          archivedAt: null,
          createdAt: new Date(),
        },
        {
          id: "notif-snoozed",
          userId: "user-test-1",
          organizationId: "org-test-1",
          metadata: { snoozedUntil: futureDate },
          archivedAt: null,
          createdAt: new Date(),
        },
      ];

      mockPrisma.notification.findMany.mockResolvedValue(mockList);
      mockPrisma.notification.count.mockResolvedValue(3);

      const res = await request(app).get(
        "/api/notifications?includeSnoozed=true&includeDismissed=true"
      );

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(3);
    });
  });

  describe("2. Single Notification (GET /api/notifications/:id)", () => {
    it("returns notification when belonging to the authenticated user and organization", async () => {
      mockPrisma.notification.findFirst.mockResolvedValue({
        id: "notif-10",
        userId: "user-test-1",
        organizationId: "org-test-1",
        title: "Deal Won",
      });

      const res = await request(app).get("/api/notifications/notif-10");

      expect(res.status).toBe(200);
      expect(res.body.id).toBe("notif-10");
      expect(mockPrisma.notification.findFirst).toHaveBeenCalledWith({
        where: {
          id: "notif-10",
          userId: "user-test-1",
          organizationId: "org-test-1",
        },
      });
    });

    it("returns 404 when notification does not exist or belongs to another user", async () => {
      mockPrisma.notification.findFirst.mockResolvedValue(null);

      const res = await request(app).get("/api/notifications/notif-unknown");
      expect(res.status).toBe(404);
    });
  });

  describe("3. Snooze Notification (PATCH /api/notifications/:id/snooze)", () => {
    it("rejects snooze if snoozedUntil is in the past", async () => {
      const pastDate = new Date(Date.now() - 60000).toISOString();

      const res = await request(app)
        .patch("/api/notifications/notif-1/snooze")
        .send({ snoozedUntil: pastDate });

      expect(res.status).toBe(400);
      expect(res.body.message).toContain("future");
    });

    it("successfully snoozes notification and emits socket event to authorized user and org rooms", async () => {
      const futureDate = new Date(Date.now() + 3600000).toISOString();
      const existing = {
        id: "notif-1",
        userId: "user-test-1",
        organizationId: "org-test-1",
      };
      const updated = {
        ...existing,
        snoozedUntil: new Date(futureDate),
      };

      mockPrisma.notification.findFirst.mockResolvedValue(existing);
      mockPrisma.notification.update.mockResolvedValue(updated);

      const res = await request(app)
        .patch("/api/notifications/notif-1/snooze")
        .send({ snoozedUntil: futureDate });

      expect(res.status).toBe(200);
      expect(mockPrisma.notification.update).toHaveBeenCalledWith({
        where: { id: "notif-1" },
        data: { snoozedUntil: new Date(futureDate) },
      });

      // Verify Socket.IO dispatch to authorized user and org rooms
      expect(mockTo).toHaveBeenCalledWith("user:user-test-1");
      expect(mockTo).toHaveBeenCalledWith("org:org-test-1");
      expect(mockEmit).toHaveBeenCalledWith("notification.snoozed", updated);
      expect(mockEmit).toHaveBeenCalledWith("notification.count.updated", {
        userId: "user-test-1",
      });
    });
  });

  describe("4. Dismiss Notification (PATCH /api/notifications/:id/dismiss)", () => {
    it("marks notification as dismissed, emits socket event, and records audit log", async () => {
      const existing = {
        id: "notif-2",
        userId: "user-test-1",
        organizationId: "org-test-1",
      };
      const updated = {
        ...existing,
        dismissedAt: new Date(),
      };

      mockPrisma.notification.findFirst.mockResolvedValue(existing);
      mockPrisma.notification.update.mockResolvedValue(updated);

      const res = await request(app).patch("/api/notifications/notif-2/dismiss");

      expect(res.status).toBe(200);
      expect(mockPrisma.notification.update).toHaveBeenCalledWith({
        where: { id: "notif-2" },
        data: { dismissedAt: expect.any(Date) },
      });

      // Verify Socket emit
      expect(mockTo).toHaveBeenCalledWith("user:user-test-1");
      expect(mockEmit).toHaveBeenCalledWith("notification.dismissed", updated);

      // Verify Audit log
      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: "org-test-1",
          action: "NOTIFICATION_DISMISSED",
          entityId: "notif-2",
        })
      );
    });
  });

  describe("5. Read Actions & Socket Rooms", () => {
    it("marks single notification as read and emits to both user and org rooms", async () => {
      const existing = {
        id: "notif-3",
        userId: "user-test-1",
        organizationId: "org-test-1",
      };
      const updated = { ...existing, read: true, readAt: new Date() };

      mockPrisma.notification.findFirst.mockResolvedValue(existing);
      mockPrisma.notification.update.mockResolvedValue(updated);

      const res = await request(app).patch("/api/notifications/notif-3/read");

      expect(res.status).toBe(200);
      expect(mockTo).toHaveBeenCalledWith("user:user-test-1");
      expect(mockTo).toHaveBeenCalledWith("org:org-test-1");
      expect(mockEmit).toHaveBeenCalledWith("notification.read", updated);
    });

    it("marks all notifications as read and notifies rooms", async () => {
      mockPrisma.notification.updateMany.mockResolvedValue({ count: 5 });

      const res = await request(app).patch("/api/notifications/read-all");

      expect(res.status).toBe(200);
      expect(res.body.count).toBe(5);
      expect(mockTo).toHaveBeenCalledWith("user:user-test-1");
      expect(mockTo).toHaveBeenCalledWith("org:org-test-1");
      expect(mockEmit).toHaveBeenCalledWith("notification.count.updated", {
        userId: "user-test-1",
      });
    });
  });

  describe("6. Notification Preferences (GET & PUT /api/notifications/preferences)", () => {
    it("gets user preferences and quiet hours from notification_preferences table", async () => {
      mockPrisma.notificationPreference.findMany.mockResolvedValue([
        {
          category: "LEAD",
          channels: { inApp: true, email: false },
          quietHoursStart: "22:00",
          quietHoursEnd: "07:00",
          dnd: false,
        },
      ]);

      const res = await request(app).get("/api/notifications/preferences");

      expect(res.status).toBe(200);
      expect(res.body.preferences.LEAD).toEqual({ inApp: true, email: false });
      expect(res.body.quietHours).toEqual({ start: "22:00", end: "07:00" });
      expect(res.body.dnd).toBe(false);
    });

    it("updates preferences, quiet hours and records audit event", async () => {
      mockPrisma.notificationPreference.upsert.mockResolvedValue({});
      mockPrisma.userSetting.upsert.mockResolvedValue({
        value: { LEAD: { inApp: true, email: true } },
      });

      const res = await request(app)
        .put("/api/notifications/preferences")
        .send({
          matrix: {
            LEAD: { inApp: true, email: true },
          },
          quietHoursStart: "23:00",
          quietHoursEnd: "08:00",
          dnd: false,
        });

      expect(res.status).toBe(200);
      expect(mockPrisma.notificationPreference.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            category: "LEAD",
            quietHoursStart: "23:00",
            quietHoursEnd: "08:00",
          }),
        })
      );
      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "NOTIFICATION_PREFERENCES_UPDATED",
        })
      );
    });
  });

  describe("7. Notification Rules (CRUD /api/notification-rules)", () => {
    it("lists workspace rules", async () => {
      mockPrisma.notificationRule.findMany.mockResolvedValue([
        { id: "rule-1", name: "High Value Deal Rule", eventType: "DEAL.WON" },
      ]);

      const res = await request(app).get("/api/notification-rules");

      expect(res.status).toBe(200);
      expect(res.body.rules).toHaveLength(1);
    });

    it("creates a rule with tenant isolation and audit logging", async () => {
      const createdRule = {
        id: "rule-new",
        organizationId: "org-test-1",
        name: "Alert VIP Leads",
        eventType: "LEAD.CREATED",
        conditions: { minScore: 80 },
        actions: { priority: "high" },
        enabled: true,
        priority: 1,
      };

      mockPrisma.notificationRule.create.mockResolvedValue(createdRule);

      const res = await request(app)
        .post("/api/notification-rules")
        .send({
          name: "Alert VIP Leads",
          eventType: "LEAD.CREATED",
          conditions: { minScore: 80 },
          actions: { priority: "high" },
        });

      expect(res.status).toBe(201);
      expect(res.body.rule.id).toBe("rule-new");
      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "NOTIFICATION_RULE_CREATED",
          entityId: "rule-new",
        })
      );
    });

    it("retrieves a single rule by ID", async () => {
      mockPrisma.notificationRule.findFirst.mockResolvedValue({
        id: "rule-1",
        name: "Test Rule",
      });

      const res = await request(app).get("/api/notification-rules/rule-1");

      expect(res.status).toBe(200);
      expect(res.body.rule.id).toBe("rule-1");
    });

    it("deletes a rule and logs audit event", async () => {
      mockPrisma.notificationRule.findFirst.mockResolvedValue({
        id: "rule-del",
        name: "Rule to delete",
      });
      mockPrisma.notificationRule.delete.mockResolvedValue({});

      const res = await request(app).delete("/api/notification-rules/rule-del");

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(AuditEventService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "NOTIFICATION_RULE_DELETED",
          entityId: "rule-del",
        })
      );
    });
  });

  describe("8. Telemetry & Metrics (GET /api/notifications/metrics)", () => {
    it("exposes pipeline metrics snapshot", async () => {
      notificationMetrics.recordIngest();
      notificationMetrics.recordProcessed(2);
      notificationMetrics.recordChannelDelivery("IN_APP");
      notificationMetrics.recordSuppression("byDedupe");

      const res = await request(app).get("/api/notifications/metrics");

      expect(res.status).toBe(200);
      expect(res.body.metrics.eventsIngested).toBe(1);
      expect(res.body.metrics.eventsProcessed).toBe(1);
      expect(res.body.metrics.notificationsCreated).toBe(2);
      expect(res.body.metrics.channelDeliveries.inApp).toBe(1);
      expect(res.body.metrics.suppression.byDedupe).toBe(1);
    });
  });
});
