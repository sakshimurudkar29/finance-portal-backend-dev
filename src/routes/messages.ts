import express from 'express';
import { z } from 'zod';
import { AppError } from '../shared/error';
import { messageService } from '../services/communication/message.service';
import { presenceService } from '../services/communication/presence.service';
import {
  getIO,
  broadcastMessageNew,
  broadcastMessageUpdate,
  broadcastMessageDelete,
  broadcastThreadReply,
  broadcastMessageRead,
  broadcastMentionNew,
} from '../lib/socket';

const messagesRouter = express.Router();

const sendMessageSchema = z
  .object({
    receiverId: z.string().optional(),
    channel: z.string().optional(),
    content: z.string().trim().min(1, 'Message content cannot be empty').max(2000),
    mentionedUserIds: z.array(z.string().trim().min(1)).optional(),
  })
  .refine(
    (data) => !!data.receiverId !== !!data.channel,
    {
      message: 'Provide either receiverId or channel',
    }
  );

messagesRouter.put('/update', async (req, res, next) => {
  try {
    const user = req.user!;
    const { messageId, content } = z.object({
      messageId: z.string().min(1),
      content: z.string().trim().min(1).max(10000),
    }).parse(req.body);
    return res.json({
      success: true,
      data: await messageService.editMessage(user, messageId, content),
    });
  } catch (error) {
    return next(error);
  }
});

messagesRouter.delete('/delete/:id', async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = z.object({ id: z.string().min(1) }).parse(req.params);
    return res.json({
      success: true,
      data: await messageService.deleteMessage(user, id),
    });
  } catch (error) {
    return next(error);
  }
});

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
 *               mentionedUserIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 description: Optional list of user IDs mentioned in message
 *             required:
 *               - content
 *     responses:
 *       200:
 *         description: Message sent successfully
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
      const { receiverId, channel, content, mentionedUserIds } = parsed.data;

      // Persist to PostgreSQL database first
      const createdMessage = await messageService.sendMessage({
        organizationId: user.organizationId,
        senderId: user.userId,
        receiverId,
        channel,
        content,
        mentionedUserIds,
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
 * /messages/{messageId}/reply:
 *   post:
 *     summary: Reply to a thread parent message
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
 *               mentionedUserIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Thread reply sent successfully
 */
messagesRouter.post(
  '/:messageId/reply',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { messageId } = req.params;
      const { content, mentionedUserIds } = req.body;

      const reply = await messageService.replyToThread({
        organizationId: user.organizationId,
        senderId: user.userId,
        parentMessageId: messageId,
        content,
        mentionedUserIds,
      });

      try {
        const io = getIO();
        broadcastThreadReply(io, reply);
      } catch {}

      return res.json({
        success: true,
        message: 'Thread reply sent successfully',
        data: reply,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/{messageId}/replies:
 *   get:
 *     summary: Get all replies for a thread
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: path
 *         name: messageId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: List of thread replies
 */
messagesRouter.get(
  '/:messageId/replies',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { messageId } = req.params;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;

      const replies = await messageService.getThreadReplies({
        organizationId: user.organizationId,
        userId: user.userId,
        parentMessageId: messageId,
        limit,
        offset,
      });

      return res.json({
        success: true,
        data: replies,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/{messageId}/read:
 *   post:
 *     summary: Mark a single message as read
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
 *         description: Message marked as read
 */
messagesRouter.post(
  '/:messageId/read',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { messageId } = req.params;
      const readResult = await messageService.markMessageRead({
        organizationId: user.organizationId,
        userId: user.userId,
        messageId,
      });

      try {
        const io = getIO();
        broadcastMessageRead(io, readResult);
      } catch {}

      return res.json({
        success: true,
        message: 'Message marked as read',
        data: readResult,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/read-all:
 *   post:
 *     summary: Mark all messages in a channel or direct chat as read
 *     tags:
 *       - Messages
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               channel:
 *                 type: string
 *               peerUserId:
 *                 type: string
 *     responses:
 *       200:
 *         description: All unread messages marked as read
 */
messagesRouter.post(
  '/read-all',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { channel, peerUserId } = req.body || {};
      const result = await messageService.markAllMessagesRead({
        organizationId: user.organizationId,
        userId: user.userId,
        channel,
        peerUserId,
      });

      try {
        const io = getIO();
        broadcastMessageRead(io, {
          readerId: user.userId,
          readerName: (user as any).name || 'Team Member',
          organizationId: user.organizationId,
          channel: channel || null,
          receiverId: peerUserId || null,
          readAt: result.readAt,
        });
      } catch {}

      return res.json({
        success: true,
        message: `Marked ${result.count} messages as read`,
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/unread-count:
 *   get:
 *     summary: Get unread message counts
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: query
 *         name: channel
 *         schema:
 *           type: string
 *       - in: query
 *         name: peerUserId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Unread message count
 */
messagesRouter.get(
  '/unread-count',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const channel = req.query.channel as string | undefined;
      const peerUserId = req.query.peerUserId as string | undefined;

      const unreadCount = await messageService.getUnreadCount({
        organizationId: user.organizationId,
        userId: user.userId,
        channel,
        peerUserId,
      });

      return res.json({
        success: true,
        unreadCount,
        data: { unreadCount },
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/sync:
 *   get:
 *     summary: Sync missed messages and unread counts for reconnect recovery
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: query
 *         name: since
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: channel
 *         schema:
 *           type: string
 *       - in: query
 *         name: peerUserId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Recovered messages and unread counts
 */
messagesRouter.get(
  '/sync',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const sinceStr = req.query.since as string;
      if (!sinceStr) {
        return next(AppError.badRequest('since query parameter is required'));
      }

      const channel = req.query.channel as string | undefined;
      const peerUserId = req.query.peerUserId as string | undefined;

      const result = await messageService.syncMissedMessages({
        organizationId: user.organizationId,
        userId: user.userId,
        since: sinceStr,
        channel,
        peerUserId,
      });

      return res.json({
        success: true,
        data: result,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/presence:
 *   get:
 *     summary: Get active presence list for organization
 *     tags:
 *       - Messages
 *     responses:
 *       200:
 *         description: List of user presence entries
 */
messagesRouter.get(
  '/presence',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const presenceList = presenceService.getOrganizationPresence(user.organizationId);

      return res.json({
        success: true,
        data: presenceList,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @swagger
 * /messages/mention:
 *   post:
 *     summary: Explicitly register and notify user mention
 *     tags:
 *       - Messages
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - messageId
 *               - mentionedUserId
 *             properties:
 *               messageId:
 *                 type: string
 *               mentionedUserId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Mention processed successfully
 */
messagesRouter.post(
  '/mention',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { messageId, mentionedUserId } = req.body;
      const mentionResult = await messageService.handleMention({
        organizationId: user.organizationId,
        senderId: user.userId,
        messageId,
        mentionedUserId,
      });

      try {
        const io = getIO();
        broadcastMentionNew(io, mentionResult);
      } catch {}

      return res.json({
        success: true,
        data: mentionResult,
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
 *     summary: Retrieve messages for a channel or direct chat
 *     tags:
 *       - Messages
 *     parameters:
 *       - in: query
 *         name: channel
 *         schema:
 *           type: string
 *       - in: query
 *         name: receiverId
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: List of messages
 */
messagesRouter.get(
  '/get-messages',
  async (req, res, next) => {
    try {
      const user = req.user!;
      if (!user.organizationId) {
        return next(AppError.badRequest('Organization ID missing'));
      }

      const { channel, receiverId } = req.query;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;

      const messages = await messageService.getMessages({
        organizationId: user.organizationId,
        userId: user.userId,
        receiverId: receiverId as string | undefined,
        channel: channel as string | undefined,
        limit,
        offset,
      });

      return res.json({
        success: true,
        data: messages,
        messages,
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