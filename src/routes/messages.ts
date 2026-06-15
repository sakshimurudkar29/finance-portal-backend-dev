import express from 'express';
import { z } from 'zod';
import {prisma} from '../lib/prisma'; 
import { AppError } from '../shared/error';

const messagesRouter = express.Router();

const sendMessageSchema = z
  .object({
    receiverId: z.string().optional(),
    channel: z.string().optional(),
    content: z.string().trim().min(1).max(2000),
  })
  .refine(
    (data) => !!data.receiverId !== !!data.channel,
    {
      message: 'Provide either receiverId or channel',
    }
  );

/**
 * @swagger
 * /messages/send:
 *   post:
 *     summary: Send a message to a user or channel
 *     tags:
 *       - Messages
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               receiverId:
 *                 type: string
 *                 description: ID of the receiver (for direct messages)
 *               channel:
 *                 type: string
 *                 description: Channel name (for channel messages)
 *               content:
 *                 type: string
 *                 description: The message content
 *             required:
 *               - content
 *     responses:
 *       200:
 *         description: Message sent successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 data:
 *                   $ref: '#/components/schemas/TeamMessage'
 */
messagesRouter.post(
  '/send',
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }
      const parsed = sendMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, message: parsed.error.errors[0]?.message || 'Invalid input' });
      }
      const { receiverId, channel, content } = parsed.data;
      let type: 'DIRECT' | 'CHANNEL';
      if (receiverId) {
        type = 'DIRECT';
      } else if (channel) {
        type = 'CHANNEL';
      } else {
        return res.status(400).json({ success: false, message: 'Provide either receiverId or channel' });
      }
      const createdMessage = await prisma.teamMessage.create({
        data: {
          organizationId: user.organizationId,
          senderId: user.userId,
          receiverId: receiverId || null,
          channel: channel || null,
          content,
          type,
        },
      });
      return res.json({
        success: true,
        message: 'Message sent successfully',
        data: createdMessage,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/get-messages:
 *   get:
 *     summary: Get messages for a direct conversation or channel
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: query
 *         name: receiverId
 *         schema:
 *           type: string
 *         description: ID of the receiver (for direct messages)
 *       - in: query
 *         name: channel
 *         schema:
 *           type: string
 *         description: Channel name (for channel messages)
 *     responses:
 *       200:
 *         description: List of messages
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/TeamMessage'
 */
messagesRouter.get(
  '/get-messages',
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }
      const { receiverId, channel } = req.query as { receiverId?: string; channel?: string };
      if (!receiverId && !channel) {
        return res.status(400).json({ success: false, message: 'receiverId or channel query param required' });
      }
      let messages;
      if (receiverId) {
        // Fetch direct messages between current user and receiver (both directions)
        messages = await prisma.teamMessage.findMany({
          where: {
            organizationId: user.organizationId,
            type: 'DIRECT',
            OR: [
              { senderId: user.userId, receiverId },
              { senderId: receiverId, receiverId: user.userId },
            ],
          },
          orderBy: { createdAt: 'asc' },
          include: {
            sender: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            receiver: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        });
      } else if (channel) {
        // Fetch channel messages
        messages = await prisma.teamMessage.findMany({
          where: {
            organizationId: user.organizationId,
            type: 'CHANNEL',
            channel,
          },
          orderBy: { createdAt: 'asc' },
          include: {
            sender: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
            receiver: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        });
      }
      return res.json({
        success: true,
        data: messages,
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default messagesRouter;