import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { getActiveProvider, ZII_SYSTEM, getFallbackReply } from "../services/aiProviderService";
import type { ChatMessage } from "../services/aiProviderService";
import { AppError, ErrorCode } from "../shared/error";

export const chatRouter = Router();

/**
 * @openapi
 * /chat/session:
 *   post:
 *     tags: [Chat]
 *     summary: Create a new chat session
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *     responses:
 *       201:
 *         description: Session created
 */
chatRouter.post("/session", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;
    const { title } = req.body as { title?: string };

    const session = await prisma.chatSession.create({
      data: {
        userId,
        organizationId,
        title: title ?? "New Chat",
      },
    });

    return res.status(201).json(session);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /chat/sessions:
 *   get:
 *     tags: [Chat]
 *     summary: List current user's chat sessions
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Session list
 */
chatRouter.get("/sessions", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;

    const sessions = await prisma.chatSession.findMany({
      where: { userId, organizationId },
      orderBy: { updatedAt: "desc" },
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
          take: 1,
        },
      },
    });

    return res.json(sessions);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /chat/session/{sessionId}:
 *   get:
 *     tags: [Chat]
 *     summary: Get one chat session with messages
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session details
 *       404:
 *         description: Session not found
 */
chatRouter.get("/session/:sessionId", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;
    const { sessionId } = req.params;

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId, organizationId },
      include: {
        messages: { orderBy: { createdAt: "asc" } },
      },
    });

    if (!session) {
      return next(AppError.notFound("Chat session not found.", ErrorCode.NOT_FOUND));
    }

    return res.json(session);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /chat/message:
 *   post:
 *     tags: [Chat]
 *     summary: Send user message and receive assistant response
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sessionId, message]
 *             properties:
 *               sessionId:
 *                 type: string
 *               message:
 *                 type: string
 *     responses:
 *       200:
 *         description: Assistant response
 *       400:
 *         description: Invalid request payload
 *       404:
 *         description: Session not found
 */
chatRouter.post("/message", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;
    const { sessionId, message } = req.body as {
      sessionId: string;
      message: string;
    };

    if (!sessionId || !message?.trim()) {
      return next(AppError.badRequest("sessionId and message are required."));
    }

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId, organizationId },
    });

    if (!session) {
      return next(AppError.notFound("Chat session not found.", ErrorCode.NOT_FOUND));
    }

    await prisma.chatMessage.create({
      data: {
        sessionId,
        role: "user",
        content: message.trim(),
      },
    });

    const history = await prisma.chatMessage.findMany({
      where: { sessionId },
      orderBy: { createdAt: "asc" },
    });

    const messages: ChatMessage[] = history.map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    }));

    let reply = "";
    let providerName = "fallback";
    let modelName: string | null = null;

    try {
      const provider = getActiveProvider();
      providerName = provider.name;
      reply = await provider.chat(messages, ZII_SYSTEM);
    } catch {
      providerName = "fallback";
      reply = getFallbackReply(messages);
    }

    const assistantMessage = await prisma.chatMessage.create({
      data: {
        sessionId,
        role: "assistant",
        content: reply,
        provider: providerName,
        model: modelName,
      },
    });

    await prisma.chatSession.update({
      where: { id: sessionId },
      data: { updatedAt: new Date() },
    });

    return res.json({
      message: assistantMessage,
      reply,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /chat/session/{sessionId}:
 *   delete:
 *     tags: [Chat]
 *     summary: Delete a chat session and its messages
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: sessionId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Session deleted
 *       404:
 *         description: Session not found
 */
chatRouter.delete("/session/:sessionId", requireAuth, async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;
    const { sessionId } = req.params;

    const session = await prisma.chatSession.findFirst({
      where: { id: sessionId, userId, organizationId },
    });

    if (!session) {
      return next(AppError.notFound("Chat session not found.", ErrorCode.NOT_FOUND));
    }

    await prisma.chatMessage.deleteMany({ where: { sessionId } });
    await prisma.chatSession.delete({ where: { id: sessionId } });

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});
