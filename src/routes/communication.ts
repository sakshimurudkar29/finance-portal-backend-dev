import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const communicationRouter = Router();



/**
 * @openapi
 * /api/communications/inbox:
 *   get:
 *     tags: [Communications]
 *     summary: Unified communication inbox
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: type
 *         schema:
 *           type: string
 *           enum: [EMAIL, WHATSAPP, CALL, MEETING]
 *     responses:
 *       200:
 *         description: Communication feed
 */

communicationRouter.get("/inbox", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const querySchema = z.object({
      type: z
        .enum(["EMAIL", "WHATSAPP", "CALL", "MEETING"])
        .optional(),
    });

    const { type } = querySchema.parse(req.query);

    let feed: any[] = [];

    if (!type || type === "EMAIL") {
      const emails = await prisma.email.findMany({
        where: {
          organizationId: user.organizationId,
        },
      });

      feed.push(
        ...emails.map((e) => ({
          id: e.id,
          type: "EMAIL",
          title: e.subject,
          description: e.to,
          timestamp: e.createdAt,
        }))
      );
    }

    if (!type || type === "WHATSAPP") {
      const messages = await prisma.whatsAppMessage.findMany({
        where: {
          conversation: {
            organizationId: user.organizationId,
          },
        },
        include: {
          conversation: true,
        },
      });

      feed.push(
        ...messages.map((m) => ({
          id: m.id,
          type: "WHATSAPP",
          title: m.conversation.phoneNumber,
          description: m.message,
          timestamp: m.createdAt,
        }))
      );
    }

    if (!type || type === "CALL") {
      const calls = await prisma.call.findMany({
        where: {
          organizationId: user.organizationId,
        },
      });

      feed.push(
        ...calls.map((c) => ({
          id: c.id,
          type: "CALL",
          title: c.outcome,
          description: c.notes ?? "",
          timestamp: c.createdAt,
        }))
      );
    }

    if (!type || type === "MEETING") {
      const meetings = await prisma.meeting.findMany({
        where: {
          organizationId: user.organizationId,
        },
      });

      feed.push(
        ...meetings.map((m) => ({
          id: m.id,
          type: "MEETING",
          title: m.title,
          description: m.location ?? m.meetingLink ?? "",
          timestamp: m.startTime,
        }))
      );
    }

    feed.sort(
      (a, b) =>
        new Date(b.timestamp).getTime() -
        new Date(a.timestamp).getTime()
    );

    return res.status(200).json(feed);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/communications/stats:
 *   get:
 *     tags: [Communications]
 *     summary: Get communication statistics for today
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Communication statistics
 */
communicationRouter.get('/stats', async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(
        AppError.badRequest('Organization ID missing')
      );
    }

    const start = new Date();
    start.setHours(0, 0, 0, 0);

    const end = new Date();
    end.setHours(23, 59, 59, 999);

    const organizationId = user.organizationId;

    const [
      emailsSent,
      whatsAppMessages,
      calls,
      meetings,
    ] = await Promise.all([
      prisma.email.count({
        where: {
          organizationId,
          createdAt: {
            gte: start,
            lte: end,
          },
        },
      }),

      prisma.whatsAppMessage.count({
        where: {
          conversation: {
            organizationId,
          },
          createdAt: {
            gte: start,
            lte: end,
          },
        },
      }),

      prisma.call.count({
        where: {
          organizationId,
          createdAt: {
            gte: start,
            lte: end,
          },
        },
      }),

      prisma.meeting.count({
        where: {
          organizationId,
          createdAt: {
            gte: start,
            lte: end,
          },
        },
      }),
    ]);

    return res.status(200).json({
      emailsSent,
      whatsAppMessages,
      calls,
      meetings,
    });
  } catch (err) {
    return next(err);
  }
});