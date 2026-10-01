import express from 'express';
import { z } from 'zod';
import { AppError } from '../shared/error';
import { messageService } from '../services/communication/message.service';
import {
  getIO,
  broadcastMessageNew,
  broadcastMessageUpdate,
  broadcastMessageDelete,
} from '../lib/socket';

const messagesRouter = express.Router();

const sendMessageSchema = z
  .object({
    receiverId: z.string().optional(),
    channel: z.string().optional(),
    content: z.string().trim().min(1, 'Message content cannot be empty').max(2000),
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
        return res.status(400).json({
          success: false,
          message: parsed.error.errors[0]?.message || 'Invalid input',
        });
      }
      const { receiverId, channel, content } = parsed.data;

      // Persist to PostgreSQL database first
      const createdMessage = await messageService.sendMessage({
        organizationId: user.organizationId,
        senderId: user.userId,
        receiverId,
        channel,
        content,
      });

      // Broadcast real-time Socket.IO event to authorized recipients
      try {
        const io = getIO();
        broadcastMessageNew(io, createdMessage);
      } catch {
        // Socket.io might not be initialized in isolated test environments
      }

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
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *         description: Number of messages to retrieve
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *         description: Number of messages to skip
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
      const { receiverId, channel, limit, offset } = req.query as {
        receiverId?: string;
        channel?: string;
        limit?: string;
        offset?: string;
      };

      if (!receiverId && !channel) {
        return res.status(400).json({
          success: false,
          message: 'receiverId or channel query param required',
        });
      }

      const messages = await messageService.getMessages({
        organizationId: user.organizationId,
        userId: user.userId,
        receiverId,
        channel,
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0,
      });

      return res.json({
        success: true,
        data: messages,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/{messageId}:
 *   put:
 *     summary: Update an existing message
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: path
 *         name: messageId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - content
 *             properties:
 *               content:
 *                 type: string
 *     responses:
 *       200:
 *         description: Message updated successfully
 */
messagesRouter.put(
  '/:messageId',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { messageId } = req.params;
      const { content } = req.body;

      const updated = await messageService.updateMessage({
        organizationId: user.organizationId,
        userId: user.userId,
        messageId,
        content,
        userRole: user.role,
      });

      try {
        const io = getIO();
        broadcastMessageUpdate(io, updated);
      } catch {
        // Socket.io might not be initialized in isolated test environments
      }

      return res.json({
        success: true,
        message: 'Message updated successfully',
        data: updated,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/{messageId}:
 *   delete:
 *     summary: Delete an existing message
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: path
 *         name: messageId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Message deleted successfully
 */
messagesRouter.delete(
  '/:messageId',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { messageId } = req.params;

      const deleted = await messageService.deleteMessage({
        organizationId: user.organizationId,
        userId: user.userId,
        messageId,
        userRole: user.role,
      });

      try {
        const io = getIO();
        broadcastMessageDelete(io, deleted);
      } catch {
        // Socket.io might not be initialized in isolated test environments
      }

      return res.json({
        success: true,
        message: 'Message deleted successfully',
        data: deleted,
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default messagesRouter;