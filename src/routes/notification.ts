import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { createNotification } from "../services/notification.service";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { getIO } from "../lib/socket";

export const notificationRouter = Router();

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
notificationRouter.post("/events", async (req, res, next) => {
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
  "LEAD", "DEAL", "TASK", "WHATSAPP", "EMAIL", "CALL", "CALENDAR", "PAYMENT", "SYSTEM",
] as const;
const preferenceChannelSchema = z.object({
  inApp: z.boolean().optional(),
  email: z.boolean().optional(),
  push: z.boolean().optional(),
  sound: z.boolean().optional(),
});

const preferenceMatrixSchema = z.record(z.enum(NOTIFICATION_CATEGORIES), preferenceChannelSchema);

const PREFERENCES_KEY = "notif.preferences.matrix";

/**
 * @openapi
 * /api/notifications:
 *   post:
 *     tags: [Notifications]
 *     summary: Create a notification
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userId, title, message, type]
 *             properties:
 *               userId:
 *                 type: string
 *               title:
 *                 type: string
 *               message:
 *                 type: string
 *               type:
 *                 type: string
 *                 enum: [INFO, SUCCESS, WARNING, ERROR]
 *               priority:
 *                 type: string
 *                 enum: [normal, reminder, critical]
 *                 default: normal
 *               entityType:
 *                 type: string
 *                 description: e.g. LEAD, DEAL, TASK, MEETING, INVOICE, PAYMENT
 *               entityId:
 *                 type: string
 *               deepLink:
 *                 type: string
 *                 description: Optional explicit redirect path. If omitted, auto-generated from entityType + entityId (e.g. /crm/leads/{entityId}).
 *               metadata:
 *                 type: object
 *                 description: Optional extra context data
 *     responses:
 *       201:
 *         description: Notification created
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id:
 *                   type: string
 *                 organizationId:
 *                   type: string
 *                 userId:
 *                   type: string
 *                 title:
 *                   type: string
 *                 message:
 *                   type: string
 *                 type:
 *                   type: string
 *                 priority:
 *                   type: string
 *                   enum: [normal, reminder, critical]
 *                 entityType:
 *                   type: string
 *                   nullable: true
 *                 entityId:
 *                   type: string
 *                   nullable: true
 *                 deepLink:
 *                   type: string
 *                   nullable: true
 *                 metadata:
 *                   type: object
 *                   nullable: true
 *                 read:
 *                   type: boolean
 *                 readAt:
 *                   type: string
 *                   format: date-time
 *                   nullable: true
 *                 createdAt:
 *                   type: string
 *                   format: date-time
 */
notificationRouter.post("/", async (req, res, next) => {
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
 *     summary: Get notification feed (cursor-paginated)
 *     description: Supports cursor-based pagination to avoid missing/duplicated items during realtime feed updates. Pass the `nextCursor` from the previous response as `cursor` to fetch the next page.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: read
 *         schema:
 *           type: string
 *           enum: [true, false]
 *       - in: query
 *         name: unreadOnly
 *         schema:
 *           type: string
 *           enum: [true, false]
 *         description: Shortcut equivalent to read=false
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [normal, reminder, critical]
 *         description: Filter notifications by priority level
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *           enum: [LEAD, DEAL, TASK, WHATSAPP, EMAIL, CALL, CALENDAR, PAYMENT, SYSTEM]
 *         description: Filter notifications by category
 *       - in: query
 *         name: cursor
 *         schema:
 *           type: string
 *         description: Notification ID to paginate from (returned as nextCursor in the previous response)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: number
 *           default: 20
 *           maximum: 100
 *     responses:
 *       200:
 *         description: Cursor-paginated notification feed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 unreadCount:
 *                   type: number
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     limit:
 *                       type: number
 *                     nextCursor:
 *                       type: string
 *                       nullable: true
 *                     hasNext:
 *                       type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       title:
 *                         type: string
 *                       message:
 *                         type: string
 *                       type:
 *                         type: string
 *                       priority:
 *                         type: string
 *                         enum: [normal, reminder, critical]
 *                       category:
 *                         type: string
 *                         nullable: true
 *                       action:
 *                         type: string
 *                         nullable: true
 *                       actorId:
 *                         type: string
 *                         nullable: true
 *                       actorName:
 *                         type: string
 *                         nullable: true
 *                       actorAvatar:
 *                         type: string
 *                         nullable: true
 *                       entityType:
 *                         type: string
 *                         nullable: true
 *                       entityId:
 *                         type: string
 *                         nullable: true
 *                       deepLink:
 *                         type: string
 *                         nullable: true
 *                         description: Frontend redirect path for this notification's related record
 *                       metadata:
 *                         type: object
 *                         nullable: true
 *                       read:
 *                         type: boolean
 *                       readAt:
 *                         type: string
 *                         format: date-time
 *                         nullable: true
 *                       archivedAt:
 *                         type: string
 *                         format: date-time
 *                         nullable: true
 *                       createdAt:
 *                         type: string
 *                         format: date-time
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
      cursor: z.string().optional(),
      limit: z.coerce.number().int().positive().max(100).default(20),
    });

    const { read, priority, category, unreadOnly, cursor, limit } = schema.parse(req.query);

    const where: any = {
      userId: user.userId,
      organizationId: user.organizationId,
      archivedAt: null, // exclude archived notifications from the default feed
    };

    if (read !== undefined) where.read = read === "true";
    if (unreadOnly === "true") where.read = false;
    if (priority !== undefined) where.priority = priority;
    if (category !== undefined) where.category = category;

    const notifications = await prisma.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: cursor ? limit + 1 : limit,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });

    let nextCursor: string | null = null;
    if (notifications.length > limit) {
      const next = notifications.pop();
      nextCursor = next?.id ?? null;
    }

    const unreadCount = await prisma.notification.count({
      where: { userId: user.userId, organizationId: user.organizationId, read: false, archivedAt: null },
    });

    return res.status(200).json({
      data: notifications,
      pagination: { limit, nextCursor, hasNext: nextCursor !== null },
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
 *         description: Unread counts
 */
notificationRouter.get("/unread-count", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const where = {
      userId: user.userId,
      organizationId: user.organizationId,
      read: false,
      archivedAt: null,
    };

    const [total, byCategory] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.groupBy({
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
 *     summary: Get user notification preference matrix
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Preference matrix
 */
notificationRouter.get("/preferences", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const setting = await prisma.userSetting.findUnique({
      where: {
        organizationId_userId_key: {
          organizationId: user.organizationId,
          userId: user.userId,
          key: PREFERENCES_KEY,
        },
      },
    });

    return res.status(200).json({ preferences: setting?.value ?? {} });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notifications/preferences:
 *   put:
 *     tags: [Notifications]
 *     summary: Update user notification preference matrix
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             additionalProperties:
 *               type: object
 *               properties:
 *                 inApp:
 *                   type: boolean
 *                 email:
 *                   type: boolean
 *                 push:
 *                   type: boolean
 *                 sound:
 *                   type: boolean
 *     responses:
 *       200:
 *         description: Preferences updated
 */
notificationRouter.put("/preferences", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const input = preferenceMatrixSchema.parse(req.body);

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
        value: input,
      },
      update: {
        value: input,
      },
    });

    return res.status(200).json({ preferences: setting.value });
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
 *     description: Called on click-through — when the user clicks a notification (e.g. to follow its deepLink), the frontend calls this to auto-mark it as read.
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
 *       404:
 *         description: Notification not found
 */
notificationRouter.patch("/:id/read", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const notification = await prisma.notification.findFirst({
      where: { id, userId: user.userId },
    });

    if (!notification) return next(AppError.notFound("Notification not found"));

    const updated = await prisma.notification.update({
      where: { id },
      data: { read: true, readAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`org:${updated.organizationId}`).emit("notification.read", updated);
      io.to(`org:${updated.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch (err) {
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
 *         description: All notifications marked as read
 */
notificationRouter.patch("/read-all", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const categorySchema = z.object({ category: z.enum(NOTIFICATION_CATEGORIES).optional() });
    const { category } = categorySchema.parse(req.query);

    const result = await prisma.notification.updateMany({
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
      io.to(`org:${user.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch (err) {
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
// NOTE: hard-delete retained for backward compatibility, but the spec's
// soft-delete flow (below) is the recommended path going forward.
notificationRouter.delete("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const notification = await prisma.notification.findFirst({
      where: { id, userId: user.userId },
    });

    if (!notification) return next(AppError.notFound("Notification not found"));

    await prisma.notification.delete({ where: { id } });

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
 *       404:
 *         description: Notification not found
 */
notificationRouter.patch("/:id/archive", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const notification = await prisma.notification.findFirst({
      where: { id, userId: user.userId },
    });

    if (!notification) return next(AppError.notFound("Notification not found"));

    const updated = await prisma.notification.update({
      where: { id },
      data: { archivedAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`org:${updated.organizationId}`).emit("notification.archived", updated);
      io.to(`org:${updated.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch (err) {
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
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               ids:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: If omitted, archives all read+unarchived notifications for the user
 *     responses:
 *       200:
 *         description: Notifications archived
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

    const result = await prisma.notification.updateMany({
      where,
      data: { archivedAt: new Date() },
    });

    try {
      const io = getIO();
      io.to(`org:${user.organizationId}`).emit("notification.count.updated", { userId: user.userId });
    } catch (err) {
      // Socket not initialized — skip
    }

    return res.status(200).json({ message: `${result.count} notifications archived`, count: result.count });
  } catch (err) {
    return next(err);
  }
});