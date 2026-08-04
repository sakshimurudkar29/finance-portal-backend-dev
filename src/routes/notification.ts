import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { createNotification } from "../services/notification.service";

export const notificationRouter = Router();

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
 *     summary: Get notifications for current user
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: read
 *         schema:
 *           type: string
 *           enum: [true, false]
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [normal, reminder, critical]
 *         description: Filter notifications by priority level
 *       - in: query
 *         name: limit
 *         schema:
 *           type: number
 *       - in: query
 *         name: offset
 *         schema:
 *           type: number
 *     responses:
 *       200:
 *         description: List of notifications
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 total:
 *                   type: number
 *                 unreadCount:
 *                   type: number
 *                 limit:
 *                   type: number
 *                 offset:
 *                   type: number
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
      limit: z.coerce.number().int().positive().default(20),
      offset: z.coerce.number().int().min(0).default(0),
    });

    const { read, priority, limit, offset } = schema.parse(req.query);

    const where: any = {
      userId: user.userId,
      organizationId: user.organizationId,
    };

    if (read !== undefined) {
      where.read = read === "true";
    }

    if (priority !== undefined) {
      where.priority = priority;
    }

    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({
        where: { userId: user.userId, organizationId: user.organizationId, read: false },
      }),
    ]);

    return res.status(200).json({ total, unreadCount, limit, offset, data: notifications });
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

    const result = await prisma.notification.updateMany({
      where: {
        userId: user.userId,
        organizationId: user.organizationId,
        read: false,
      },
      data: { read: true, readAt: new Date() },
    });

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