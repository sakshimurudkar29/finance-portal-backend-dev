import { z } from "zod";
import { prisma } from "../lib/prisma";
import express from "express";

export const whatsappRouter = express.Router();

const sendMessageSchema = z.object({
  to: z.string().min(10),
  message: z.string().min(1),
});

const webhookSchema = z.object({
  phoneNumber: z.string().optional(),
  message: z.string().optional(),
  metaId: z.string().optional(),
}).passthrough();


/**
 * @openapi
 * /whatsapp/send:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Send WhatsApp message
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - to
 *               - message
 *             properties:
 *               to:
 *                 type: string
 *               message:
 *                 type: string
 *     responses:
 *       200:
 *         description: Message sent successfully
 */
whatsappRouter.post("/send", async (req, res, next) => {
  try {
    const { to, message } = sendMessageSchema.parse(req.body);

    return res.status(200).json({
      success: true,
      message: "WhatsApp send endpoint stub created",
      data: {
        to,
        message,
      },
    });
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/webhook:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Receive incoming WhatsApp webhook events
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Webhook processed successfully
 */
whatsappRouter.post("/webhook", async (req, res, next) => {
  try {
    const payload = webhookSchema.parse(req.body);

    return res.status(200).json({
      success: true,
      payload,
    });
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/conversations:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Get all WhatsApp conversations
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of conversations
 */
whatsappRouter.get("/conversations", async (req, res, next) => {
  try {
    const user = req.user as any;

    const conversations =
      await prisma.whatsAppConversation.findMany({
        where: {
          organizationId: user.organizationId,
        },
        include: {
          _count: {
            select: {
              messages: true,
            },
          },
          messages: {
            take: 1,
            orderBy: {
              createdAt: "desc",
            },
          },
        },
        orderBy: {
          updatedAt: "desc",
        },
      });

    return res.status(200).json(conversations);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/conversations/{id}/messages:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Get messages for a WhatsApp conversation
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
 *         description: Conversation messages
 */
whatsappRouter.get(
  "/conversations/:id/messages",
  async (req, res, next) => {
    try {
      const paramsSchema = z.object({
        id: z.string().min(1),
      });

      const { id } = paramsSchema.parse(req.params);

      const messages =
        await prisma.whatsAppMessage.findMany({
          where: {
            conversationId: id,
          },
          orderBy: {
            createdAt: "asc",
          },
        });

      return res.status(200).json(messages);
    } catch (err) {
      next(err);
    }
  }
);