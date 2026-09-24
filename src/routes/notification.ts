import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { createNotification } from "../services/notification.service";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { notificationMetrics } from "../services/notification/notificationMetrics.service";
import {
  eventIngestionRateLimiter,
  notificationCreationRateLimiter,
} from "../middleware/notificationRateLimit";
import { AuditEventService } from "../services/auditEvent.service";
import { getIO } from "../lib/socket";

export const notificationRouter = Router();

/**
 * @openapi
 * /api/notifications/metrics:
 *   get:
 *     tags: [Notifications]
 *     summary: Get notification system telemetry and delivery metrics
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notification metrics telemetry
 */
notificationRouter.get("/metrics", async (_req, res) => {
  const metrics = notificationMetrics.getMetrics();
  return res.status(200).json({ metrics });
});

/**
 * @openapi
 * /api/notifications/events:
 *   post:
 *     tags: [Notifications]
 *     summary: Ingest domain event and run notification decision pipeline
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [eventId, eventType, aggregateType, aggregateId, idempotencyKey]
 *     responses:
 *       201:
 *         description: Event ingested and pipeline executed
 *       400:
 *         description: Contract validation error
 */
notificationRouter.post("/events", eventIngestionRateLimiter, async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    // Ensure multi-tenant isolation: force authenticated user's organizationId
    const eventInput = {
      ...req.body,
      organizationId: user.organizationId,
      actor: req.body.actor ?? {
        id: user.userId,
      },
    };

    const response = await ingestNotificationEvent(eventInput);
    if (!response.success) {
      return res.status(400).json(response);
    }

    return res.status(201).json(response);
  } catch (err) {
    return next(err);
  }
});

const NOTIFICATION_CATEGORIES = [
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

const preferenceChannelSchema = z.object({
  inApp: z.boolean().optional(),
  email: z.boolean().optional(),
  push: z.boolean().optional(),
  whatsapp: z.boolean().optional(),
  sound: z.boolean().optional(),
});

const preferenceMatrixSchema = z.record(z.enum(NOTIFICATION_CATEGORIES), preferenceChannelSchema);

const PREFERENCES_KEY = "notif.preferences.matrix";

/**
 * @openapi
 * /api/notifications:
 *   post:
 *     tags: [Notifications]
 *     summary: Create a notification directly (bypass decision pipeline)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Notification created
 */
notificationRouter.post("/", notificationCreationRateLimiter, async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const schema = z.object({
      userId: z.string(),
      title: z.string().min(1),
      message: z.string().min(1),
      type: z.enum(["INFO", "SUCCESS", "WARNING", "ERROR"]),
      priority: z.enum(["normal", "reminder", "critical"]).optional(),
      entityType: z.string().optional(),
      entityId: z.string().optional(),
      deepLink: z.string().optional(),
      metadata: z.record(z.any()).optional(),
    });

    const input = schema.parse(req.body);

    const notification = await createNotification({
      organizationId: user.organizationId,
      bypassPreferences: true,
      ...input,
    });

    if (!notification) {
      return res.status(204).json({ success: true, message: "Notification suppressed by user preferences." });
    }

    return res.status(201).json(notification);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications:
 *   get:
 *     tags: [Notifications]
 *     summary: Get notification feed (cursor-paginated with snooze/dismiss support)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notification feed
 */
notificationRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const schema = z.object({
      read: z.enum(["true", "false"]).optional(),
      priority: z.enum(["normal", "reminder", "critical"]).optional(),
      category: z.enum(NOTIFICATION_CATEGORIES).optional(),
      unreadOnly: z.enum(["true", "false"]).optional(),
      includeSnoozed: z.enum(["true", "false"]).optional(),
      includeDismissed: z.enum(["true", "false"]).optional(),
      includeArchived: z.enum(["true", "false"]).optional(),
      cursor: z.string().optional(),
      offset: z.coerce.number().int().min(0).optional(),
      limit: z.coerce.number().int().positive().max(100).default(20),
    });

    const {
      read,
      priority,
      category,
      unreadOnly,
      includeSnoozed,
      includeDismissed,
      includeArchived,
      cursor,
      offset,
      limit,
    } = schema.parse(req.query);

    const andFilters: any[] = [
      { userId: user.userId, organizationId: user.organizationId },
    ];

    // Default: exclude archived
    if (includeArchived !== "true") {
      andFilters.push({ archivedAt: null });
    }

    if (read !== undefined) andFilters.push({ read: read === "true" });
    if (unreadOnly === "true") andFilters.push({ read: false });
    if (priority !== undefined) andFilters.push({ priority });
    if (category !== undefined) andFilters.push({ category });

    const where: any = { AND: andFilters };

    const takeCount = cursor ? limit + 1 : limit;
    const skipCount = cursor ? 1 : (offset ?? 0);

    const [notifications, total, unreadCount] = await Promise.all([
      (prisma as any).notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: takeCount,
        ...(cursor ? { cursor: { id: cursor }, skip: skipCount } : (offset !== undefined ? { skip: skipCount } : {})),
      }),
      (prisma as any).notification.count({ where }),
      (prisma as any).notification.count({
        where: {
          userId: user.userId,
          organizationId: user.organizationId,
          read: false,
          archivedAt: null,
        },
      }),
    ]);

    let nextCursor: string | null = null;
    if (cursor && notifications.length > limit) {
      const next = notifications.pop();
      nextCursor = next?.id ?? null;
    }

    const now = new Date();
    // In-memory filter for snooze/dismiss if present in metadata or column
    const filteredNotifications = notifications.filter((n: any) => {
      const dismissed = n.dismissedAt ?? n.metadata?.dismissedAt;
      if (includeDismissed !== "true" && dismissed) {
        return false;
      }
      const snoozed = n.snoozedUntil ?? n.metadata?.snoozedUntil;
      if (includeSnoozed !== "true" && snoozed) {
        const snoozeDate = new Date(snoozed);
        if (snoozeDate.getTime() > now.getTime()) {
          return false;
        }
      }
      return true;
    });

    const data = filteredNotifications.map((n: any) => ({
      ...n,
      dismissedAt: n.dismissedAt ?? n.metadata?.dismissedAt ?? null,
      snoozedUntil: n.snoozedUntil ?? n.metadata?.snoozedUntil ?? null,
    }));

    return res.status(200).json({
      data,
      pagination: {
        total,
        limit,
        offset: offset ?? 0,
        nextCursor,
        hasNext: nextCursor !== null || (offset !== undefined && (offset + limit < total)),
      },
      total,
      unreadCount,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/unread-count:
 *   get:
 *     tags: [Notifications]
 *     summary: Get unread notification count per category and total
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Unread notification counts
 */
notificationRouter.get("/unread-count", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const where: any = {
      userId: user.userId,
      organizationId: user.organizationId,
      read: false,
      archivedAt: null,
    };

    const [total, byCategory] = await Promise.all([
      (prisma as any).notification.count({ where }),
      (prisma as any).notification.groupBy({
        by: ["category"],
        where,
        _count: { _all: true },
      }),
    ]);

    const perCategory: Record<string, number> = {};
    for (const row of byCategory) {
      perCategory[row.category ?? "UNCATEGORIZED"] = row._count._all;
    }

    return res.status(200).json({ total, byCategory: perCategory });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/preferences:
 *   get:
 *     tags: [Notifications]
 *     summary: Get user notification preference matrix and quiet hours
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User notification preferences
 */
notificationRouter.get("/preferences", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    // Check dedicated notification_preferences table
    let dbPreferences: any[] = [];
    try {
      dbPreferences = await (prisma as any).notificationPreference.findMany({
        where: { organizationId: user.organizationId, userId: user.userId },
      });
    } catch {
      dbPreferences = [];
    }

    if (dbPreferences.length > 0) {
      const matrix: Record<string, any> = {};
      let quietHoursStart: string | null = null;
      let quietHoursEnd: string | null = null;
      let dnd = false;

      for (const pref of dbPreferences) {
        matrix[pref.category] = pref.channels;
        if (pref.quietHoursStart) quietHoursStart = pref.quietHoursStart;
        if (pref.quietHoursEnd) quietHoursEnd = pref.quietHoursEnd;
        if (pref.dnd) dnd = true;
      }

      return res.status(200).json({
        preferences: matrix,
        quietHours: { start: quietHoursStart, end: quietHoursEnd },
        dnd,
      });
    }

    // Fallback to userSetting matrix if preferences table empty
    const setting = await prisma.userSetting.findUnique({
      where: {
        organizationId_userId_key: {
          organizationId: user.organizationId,
          userId: user.userId,
          key: PREFERENCES_KEY,
        },
      },
    });

    return res.status(200).json({
      preferences: setting?.value ?? {},
      quietHours: { start: null, end: null },
      dnd: false,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/preferences:
 *   put:
 *     tags: [Notifications]
 *     summary: Update user notification preferences, channels and quiet hours
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Updated user notification preferences
 */
notificationRouter.put("/preferences", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const updatePayloadSchema = z.union([
      preferenceMatrixSchema,
      z.object({
        matrix: preferenceMatrixSchema.optional(),
        quietHoursStart: z.string().nullable().optional(),
        quietHoursEnd: z.string().nullable().optional(),
        dnd: z.boolean().optional(),
      }),
    ]);

    const parsed = updatePayloadSchema.parse(req.body);

    let matrix: Record<string, any> = {};
    let quietHoursStart: string | null = null;
    let quietHoursEnd: string | null = null;
    let dnd = false;

    if ("matrix" in parsed || "quietHoursStart" in parsed || "dnd" in parsed) {
      const advanced = parsed as {
        matrix?: Record<string, any>;
        quietHoursStart?: string | null;
        quietHoursEnd?: string | null;
        dnd?: boolean;
      };
      matrix = advanced.matrix ?? {};
      quietHoursStart = advanced.quietHoursStart ?? null;
      quietHoursEnd = advanced.quietHoursEnd ?? null;
      dnd = advanced.dnd ?? false;
    } else {
      matrix = parsed as Record<string, any>;
    }

    // Upsert into notification_preferences per category
    for (const [category, channels] of Object.entries(matrix)) {
      try {
        await (prisma as any).notificationPreference.upsert({
          where: {
            organizationId_userId_category: {
              organizationId: user.organizationId,
              userId: user.userId,
              category,
            },
          },
          create: {
            organizationId: user.organizationId,
            userId: user.userId,
            category,
            channels: channels as any,
            quietHoursStart,
            quietHoursEnd,
            dnd,
          },
          update: {
            channels: channels as any,
            quietHoursStart,
            quietHoursEnd,
            dnd,
          },
        });
      } catch {
        // Fallback gracefully if table not yet migrated
      }
    }

    // Mirror to userSetting for backward compatibility
    const setting = await prisma.userSetting.upsert({
      where: {
        organizationId_userId_key: {
          organizationId: user.organizationId,
          userId: user.userId,
          key: PREFERENCES_KEY,
        },
      },
      create: {
        organizationId: user.organizationId,
        userId: user.userId,
        key: PREFERENCES_KEY,
        value: matrix,
      },
      update: {
        value: matrix,
      },
    });

    // Audit log
    await AuditEventService.record({
      organizationId: user.organizationId,
      userId: user.userId,
      actorId: user.userId,
      action: "NOTIFICATION_PREFERENCES_UPDATED",
      entityType: "NOTIFICATION_PREFERENCES",
      entityId: user.userId,
      details: { categoriesUpdated: Object.keys(matrix), dnd },
    });

    return res.status(200).json({
      preferences: setting.value,
      quietHours: { start: quietHoursStart, end: quietHoursEnd },
      dnd,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/{id}:
 *   get:
 *     tags: [Notifications]
 *     summary: Get single notification by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Notification details
 */
notificationRouter.get("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));
    const { id } = req.params;

    const notification = await (prisma as any).notification.findFirst({
      where: { id, userId: user.userId, organizationId: user.organizationId },
    });

    if (!notification) {
      return next(AppError.notFound("Notification not found"));
    }

    return res.status(200).json(notification);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/{id}/snooze:
 *   patch:
 *     tags: [Notifications]
 *     summary: Snooze a notification until a future date/time
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Notification snoozed
 */
notificationRouter.patch("/:id/snooze", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));
    const { id } = req.params;

    const schema = z.object({
      snoozedUntil: z.string().datetime({ message: "Must be a valid ISO datetime string" }),
    });

    const { snoozedUntil } = schema.parse(req.body);
    const snoozeDate = new Date(snoozedUntil);

    if (snoozeDate.getTime() <= Date.now()) {
      return next(AppError.badRequest("snoozedUntil must be a timestamp in the future"));
    }

    const notification = await (prisma as any).notification.findFirst({
      where: { id, userId: user.userId, organizationId: user.organizationId },
    });

    if (!notification) {
      return next(AppError.notFound("Notification not found"));
    }

    const updated = await (prisma as any).notification.update({
      where: { id },
      data: { snoozedUntil: snoozeDate },
    });

    try {
      const io = getIO();
      io.to(`user:${user.userId}`).emit("notification.snoozed", updated);
      io.to(`org:${updated.organizationId}`).emit("notification.snoozed", updated);
      io.to(`user:${user.userId}`).emit("notification.count.updated", { userId: user.userId });
      io.to(`org:${updated.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch {
      // Socket not initialized — skip
    }

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/{id}/dismiss:
 *   patch:
 *     tags: [Notifications]
 *     summary: Dismiss a notification from active view
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Notification dismissed
 */
notificationRouter.patch("/:id/dismiss", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));
    const { id } = req.params;

    const notification = await (prisma as any).notification.findFirst({
      where: { id, userId: user.userId, organizationId: user.organizationId },
    });

    if (!notification) {
      return next(AppError.notFound("Notification not found"));
    }

    const updated = await (prisma as any).notification.update({
      where: { id },
      data: { dismissedAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`user:${user.userId}`).emit("notification.dismissed", updated);
      io.to(`org:${updated.organizationId}`).emit("notification.dismissed", updated);
      io.to(`user:${user.userId}`).emit("notification.count.updated", { userId: user.userId });
      io.to(`org:${updated.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch {
      // Socket not initialized — skip
    }

    await AuditEventService.record({
      organizationId: user.organizationId,
      userId: user.userId,
      actorId: user.userId,
      action: "NOTIFICATION_DISMISSED",
      entityType: "NOTIFICATION",
      entityId: id,
    });

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/{id}/read:
 *   patch:
 *     tags: [Notifications]
 *     summary: Mark notification as read
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Notification marked as read
 */
notificationRouter.patch("/:id/read", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const notification = await (prisma as any).notification.findFirst({
      where: { id, userId: user.userId, organizationId: user.organizationId },
    });

    if (!notification) return next(AppError.notFound("Notification not found"));

    const updated = await (prisma as any).notification.update({
      where: { id },
      data: { read: true, readAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`user:${user.userId}`).emit("notification.read", updated);
      io.to(`org:${updated.organizationId}`).emit("notification.read", updated);
      io.to(`user:${user.userId}`).emit("notification.count.updated", { userId: user.userId });
      io.to(`org:${updated.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch {
      // Socket not initialized — skip
    }

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/read-all:
 *   patch:
 *     tags: [Notifications]
 *     summary: Mark all notifications as read
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notifications marked as read
 */
notificationRouter.patch("/read-all", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const categorySchema = z.object({ category: z.enum(NOTIFICATION_CATEGORIES).optional() });
    const { category } = categorySchema.parse(req.query);

    const result = await (prisma as any).notification.updateMany({
      where: {
        userId: user.userId,
        organizationId: user.organizationId,
        read: false,
        ...(category ? { category } : {}),
      },
      data: { read: true, readAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`user:${user.userId}`).emit("notification.count.updated", { userId: user.userId });
      io.to(`org:${user.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch {
      // Socket not initialized — skip
    }

    return res.status(200).json({ message: `${result.count} notifications marked as read`, count: result.count });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/{id}:
 *   delete:
 *     tags: [Notifications]
 *     summary: Delete a notification
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Notification deleted
 */
notificationRouter.delete("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));
    const { id } = req.params;

    const notification = await (prisma as any).notification.findFirst({
      where: { id, userId: user.userId, organizationId: user.organizationId },
    });

    if (!notification) return next(AppError.notFound("Notification not found"));

    await (prisma as any).notification.delete({ where: { id } });

    return res.status(200).json({ message: "Notification deleted" });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/{id}/archive:
 *   patch:
 *     tags: [Notifications]
 *     summary: Soft-delete/archive a notification
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Notification archived
 */
notificationRouter.patch("/:id/archive", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));
    const { id } = req.params;

    const notification = await (prisma as any).notification.findFirst({
      where: { id, userId: user.userId, organizationId: user.organizationId },
    });

    if (!notification) return next(AppError.notFound("Notification not found"));

    const updated = await (prisma as any).notification.update({
      where: { id },
      data: { archivedAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`user:${user.userId}`).emit("notification.archived", updated);
      io.to(`org:${updated.organizationId}`).emit("notification.archived", updated);
      io.to(`user:${user.userId}`).emit("notification.count.updated", { userId: user.userId });
      io.to(`org:${updated.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch {
      // Socket not initialized — skip
    }

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/bulk-archive:
 *   post:
 *     tags: [Notifications]
 *     summary: Archive all read notifications, or a specific set of IDs
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notifications bulk archived
 */
notificationRouter.post("/bulk-archive", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const schema = z.object({ ids: z.array(z.string()).optional() });
    const { ids } = schema.parse(req.body ?? {});

    const where: any = {
      userId: user.userId,
      organizationId: user.organizationId,
      archivedAt: null,
    };

    if (ids && ids.length > 0) {
      where.id = { in: ids };
    } else {
      where.read = true;
    }

    const result = await (prisma as any).notification.updateMany({
      where,
      data: { archivedAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`user:${user.userId}`).emit("notification.count.updated", { userId: user.userId });
      io.to(`org:${user.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch {
      // Socket not initialized — skip
    }

    await AuditEventService.record({
      organizationId: user.organizationId,
      userId: user.userId,
      actorId: user.userId,
      action: "NOTIFICATIONS_BULK_ARCHIVED",
      entityType: "NOTIFICATION",
      details: { count: result.count, ids: ids ?? "all_read" },
    });

    return res.status(200).json({ message: `${result.count} notifications archived`, count: result.count });
  } catch (err) {
    return next(err);
  }
});