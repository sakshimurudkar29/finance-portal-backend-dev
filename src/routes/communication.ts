import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { communicationAuth } from "../services/communication/communicationAuth.service";
import {
  addMember,
  createChannel,
  deleteChannel,
  restoreChannel,
  getChannel,
  listChannels,
  listMembers,
  removeMember,
  updateChannel,
  updateMember,
  createDirectConversation,
  listConversations,
  sendCommunicationMessage,
  listCommunicationMessages,
  editCommunicationMessage,
  deleteCommunicationMessage,
  createGroupConversation,
  getConversation,
  listConversationMembers,
  addConversationMember,
  updateConversationMember,
  removeConversationMember,
  listCommunicationReplies,
  sendCommunicationReply,
  addCommunicationReaction,
  removeCommunicationReaction,
  markChannelRead,
  markConversationRead,
  getUnreadCommunicationCounts,
  pinCommunicationMessage,
  unpinCommunicationMessage,
  listChannelPins,
  listConversationPins,
  saveCommunicationMessage,
  unsaveCommunicationMessage,
  listSavedCommunicationMessages,
  searchCommunicationMessages,
  createCommunicationMessageLink,
  listCommunicationMessageLinks,
  deleteCommunicationMessageLink,
  listCommunicationTargetLinks,
} from "../controllers/communication.controller";

export const communicationRouter = Router();

communicationRouter.post("/channels", createChannel);
communicationRouter.get("/channels", listChannels);
communicationRouter.get("/channels/:id", getChannel);
communicationRouter.patch("/channels/:id", updateChannel);
communicationRouter.delete("/channels/:id", deleteChannel);
communicationRouter.post("/channels/:id/restore", restoreChannel);
communicationRouter.post("/channels/:id/members", addMember);
communicationRouter.get("/channels/:id/members", listMembers);
communicationRouter.patch("/channels/:id/members/:userId", updateMember);
communicationRouter.delete("/channels/:id/members/:userId", removeMember);
communicationRouter.post("/conversations/direct/:userId", createDirectConversation);
communicationRouter.post("/conversations/group", createGroupConversation);
communicationRouter.get("/conversations", listConversations);
communicationRouter.get("/conversations/:id", getConversation);
communicationRouter.post("/conversations/:id/members", addConversationMember);
communicationRouter.get("/conversations/:id/members", listConversationMembers);
communicationRouter.patch("/conversations/:id/members/:userId", updateConversationMember);
communicationRouter.delete("/conversations/:id/members/:userId", removeConversationMember);
communicationRouter.post("/messages", sendCommunicationMessage);
communicationRouter.get("/messages", listCommunicationMessages);
communicationRouter.get("/messages/:messageId/replies", listCommunicationReplies);
communicationRouter.post("/messages/:messageId/replies", sendCommunicationReply);
communicationRouter.put("/messages/:messageId/reactions", addCommunicationReaction);
communicationRouter.post("/messages/:messageId/reactions", addCommunicationReaction);
communicationRouter.delete("/messages/:messageId/reactions/:emoji", removeCommunicationReaction);
communicationRouter.patch("/messages/:messageId", editCommunicationMessage);
communicationRouter.delete("/messages/:messageId", deleteCommunicationMessage);
communicationRouter.post("/channels/:id/read", markChannelRead);
communicationRouter.post("/conversations/:id/read", markConversationRead);
communicationRouter.get("/unread", getUnreadCommunicationCounts);
communicationRouter.post("/messages/:messageId/pin", pinCommunicationMessage);
communicationRouter.delete("/messages/:messageId/pin", unpinCommunicationMessage);
communicationRouter.get("/channels/:id/pins", listChannelPins);
communicationRouter.get("/conversations/:id/pins", listConversationPins);
communicationRouter.post("/messages/:messageId/save", saveCommunicationMessage);
communicationRouter.delete("/messages/:messageId/save", unsaveCommunicationMessage);
communicationRouter.get("/saved", listSavedCommunicationMessages);
communicationRouter.get("/search", searchCommunicationMessages);
communicationRouter.get("/links", listCommunicationTargetLinks);
communicationRouter.post("/messages/:messageId/links", createCommunicationMessageLink);
communicationRouter.get("/messages/:messageId/links", listCommunicationMessageLinks);
communicationRouter.delete("/messages/:messageId/links/:linkId", deleteCommunicationMessageLink);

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
 *       - in: query
 *         name: contactId
 *         schema:
 *           type: string
 *       - in: query
 *         name: leadId
 *         schema:
 *           type: string
 *       - in: query
 *         name: dealId
 *         schema:
 *           type: string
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
 *         description: Communication feed
 */
communicationRouter.get("/inbox", async (req, res, next) => {
  try {
    const user = req.user!;

    await communicationAuth.assertOrganization(user);
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const querySchema = z.object({
      type: z.enum(["EMAIL", "WHATSAPP", "CALL", "MEETING"]).optional(),
      contactId: z.string().optional(),
      leadId: z.string().optional(),
      dealId: z.string().optional(),
      limit: z.coerce.number().int().positive().default(50),
      offset: z.coerce.number().int().min(0).default(0),
    });

    const { type, contactId, leadId, dealId, limit, offset } = querySchema.parse(req.query);
    const orgId = user.organizationId;
    let feed: any[] = [];

    if (!type || type === "EMAIL") {
      const emails = await prisma.email.findMany({
        where: {
          organizationId: orgId,
          ...(contactId && { contactId }),
          ...(leadId && { leadId }),
          ...(dealId && { dealId }),
        },
        include: {
          contact: { select: { id: true, name: true, email: true } },
          lead: { select: { id: true, name: true } },
          deal: { select: { id: true, name: true } },
        },
      });

      feed.push(
        ...emails.map((e) => ({
          id: e.id,
          type: "EMAIL",
          title: e.subject,
          description: e.to,
          timestamp: e.createdAt,
          contact: e.contact ?? null,
          lead: e.lead ?? null,
          deal: e.deal ?? null,
          metadata: { status: e.status },
        }))
      );
    }

    if (!type || type === "WHATSAPP") {
      const messages = await prisma.whatsAppMessage.findMany({
        where: {
          conversation: { organizationId: orgId },
        },
        include: {
          conversation: {
            include: {
              contact: { select: { id: true, name: true, email: true } },
            },
          },
        },
      });

      feed.push(
        ...messages.map((m) => ({
          id: m.id,
          type: "WHATSAPP",
          title: m.conversation.phoneNumber,
          description: m.message,
          timestamp: m.createdAt,
          contact: m.conversation.contact ?? null,
          lead: null,
          deal: null,
          metadata: { direction: m.direction },
        }))
      );
    }

    if (!type || type === "CALL") {
      const calls = await prisma.call.findMany({
        where: {
          organizationId: orgId,
          ...(contactId && { contactId }),
        },
        include: {
          contact: { select: { id: true, name: true, email: true } },
        },
      });

      feed.push(
        ...calls.map((c) => ({
          id: c.id,
          type: "CALL",
          title: c.outcome,
          description: c.notes ?? "",
          timestamp: c.createdAt,
          contact: c.contact ?? null,
          lead: null,
          deal: null,
          metadata: { duration: c.duration, transcriptionStatus: c.transcriptionStatus },
        }))
      );
    }

    if (!type || type === "MEETING") {
      const meetings = await prisma.meeting.findMany({
        where: {
          organizationId: orgId,
          ...(contactId && { contactId }),
          ...(leadId && { leadId }),
          ...(dealId && { dealId }),
        },
        include: {
          contact: { select: { id: true, name: true, email: true } },
          lead: { select: { id: true, name: true } },
          deal: { select: { id: true, name: true } },
        },
      });

      feed.push(
        ...meetings.map((m) => ({
          id: m.id,
          type: "MEETING",
          title: m.title,
          description: m.location ?? m.meetingLink ?? "",
          timestamp: m.startTime,
          contact: m.contact ?? null,
          lead: m.lead ?? null,
          deal: m.deal ?? null,
          metadata: { isRecurring: m.isRecurring },
        }))
      );
    }

    feed.sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const paginated = feed.slice(offset, offset + limit);

    return res.status(200).json({
      total: feed.length,
      limit,
      offset,
      data: paginated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/communications/stats:
 *   get:
 *     tags: [Communications]
 *     summary: Get communication statistics
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: period
 *         schema:
 *           type: string
 *           enum: [today, week, month, all]
 *     responses:
 *       200:
 *         description: Communication statistics
 */
communicationRouter.get("/stats", async (req, res, next) => {
  try {
    const user = req.user!;

    await communicationAuth.assertOrganization(user);
    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const querySchema = z.object({
      period: z.enum(["today", "week", "month", "all"]).default("today"),
    });

    const { period } = querySchema.parse(req.query);
    const orgId = user.organizationId;
    const now = new Date();
    let start: Date | undefined;

    if (period === "today") {
      start = new Date(now);
      start.setHours(0, 0, 0, 0);
    } else if (period === "week") {
      start = new Date(now);
      start.setDate(now.getDate() - 7);
    } else if (period === "month") {
      start = new Date(now);
      start.setMonth(now.getMonth() - 1);
    }

    const dateFilter = start ? { gte: start } : undefined;

    const [emailsSent, whatsAppMessages, calls, meetings, callsConnected, callsDuration] =
      await Promise.all([
        prisma.email.count({
          where: { organizationId: orgId, ...(dateFilter && { createdAt: dateFilter }) },
        }),
        prisma.whatsAppMessage.count({
          where: {
            conversation: { organizationId: orgId },
            ...(dateFilter && { createdAt: dateFilter }),
          },
        }),
        prisma.call.count({
          where: { organizationId: orgId, ...(dateFilter && { createdAt: dateFilter }) },
        }),
        prisma.meeting.count({
          where: { organizationId: orgId, ...(dateFilter && { createdAt: dateFilter }) },
        }),
        prisma.call.count({
          where: {
            organizationId: orgId,
            outcome: "CONNECTED",
            ...(dateFilter && { createdAt: dateFilter }),
          },
        }),
        prisma.call.aggregate({
          where: { organizationId: orgId, ...(dateFilter && { createdAt: dateFilter }) },
          _sum: { duration: true },
        }),
      ]);

    return res.status(200).json({
      period,
      emailsSent,
      whatsAppMessages,
      calls,
      callsConnected,
      totalCallDurationSeconds: callsDuration._sum.duration ?? 0,
      meetings,
      total: emailsSent + whatsAppMessages + calls + meetings,
    });
  } catch (err) {
    return next(err);
  }
});