import { MessageType, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError, ErrorCode } from "../../shared/error";
import { CommunicationUser, communicationAuth } from "./communicationAuth.service";
import { createNotification } from "../notification.service";
import {
  messageSendSchema,
  messageUpdateSchema,
  messageDeleteSchema,
  reactionAddSchema,
  reactionRemoveSchema,
  threadReplySchema,
  mentionNewSchema,
  messageReadSchema,
  recoverySyncSchema,
  MessageNewPayload,
  MessageUpdateBroadcastPayload,
  MessageDeleteEventPayload,
  ReactionBroadcastPayload,
  ThreadReplyBroadcastPayload,
  MentionBroadcastPayload,
  MessageReadBroadcastPayload,
  RecoverySyncResponsePayload,
} from "../../contracts/realtimeCommunication.contract";


const communicationMessageInclude = {
  sender: { select: { id: true, name: true, email: true, avatarUrl: true } },
  attachments: {
    include: { file: true },
  },
} satisfies Prisma.MessageInclude;

const communicationMessageResourceSelect = {
  id: true,
  organizationId: true,
  senderId: true,
  channelId: true,
  conversationId: true,
  deletedAt: true,
} satisfies Prisma.MessageSelect;


export class MessageService {
  public async sendMessage(
    user: CommunicationUser,
    input: {
      channelId?: string;
      conversationId?: string;
      content: string;
      type?: "TEXT" | "SYSTEM";
      attachments?: string[];
    }
  ): Promise<Prisma.MessageGetPayload<{ include: typeof communicationMessageInclude }>>;
  public async sendMessage(params: {
    organizationId: string;
    senderId: string;
    receiverId?: string;
    channel?: string;
    content: string;
    clientMessageId?: string;
    mentionedUserIds?: string[];
  }): Promise<MessageNewPayload>;
  public async sendMessage(
    first: CommunicationUser | {
      organizationId: string;
      senderId: string;
      receiverId?: string;
      channel?: string;
      content: string;
      clientMessageId?: string;
    },
    input?: {
      channelId?: string;
      conversationId?: string;
      content: string;
      type?: "TEXT" | "SYSTEM";
      attachments?: string[];
    }
  ) {
    if ("userId" in first) {
      return this.sendCommunicationMessage(first, input!);
    }
    return this.sendLegacyMessage(first);
  }

  private async sendCommunicationMessage(
    user: CommunicationUser,
    input: {
      channelId?: string;
      conversationId?: string;
      content: string;
      type?: "TEXT" | "SYSTEM";
      attachments?: string[];
    }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    if (Boolean(input.channelId) === Boolean(input.conversationId)) {
      throw AppError.badRequest("Exactly one of channelId or conversationId is required.");
    }
    if (input.channelId) {
      await communicationAuth.assertChannelAccess(user, input.channelId, { requireWritable: true });
    } else {
      await communicationAuth.assertConversationMember(user, input.conversationId!);
    }

    if (input.attachments?.length) {
      const files = await prisma.fileUpload.findMany({
        where: { id: { in: input.attachments }, organizationId },
        select: { id: true },
      });
      if (files.length !== input.attachments.length) {
        throw AppError.badRequest("All attachments must belong to your organization.");
      }
    }

    const message = await prisma.message.create({
      data: {
        organizationId,
        senderId: user.userId,
        channelId: input.channelId,
        conversationId: input.conversationId,
        content: input.content,
        type: (input.type ?? "TEXT") as MessageType,
        attachments: input.attachments?.length
          ? {
              create: input.attachments.map((fileId) => ({
                organizationId,
                fileId,
                uploadedById: user.userId,
              })),
            }
          : undefined,
      },
      include: communicationMessageInclude,
    });
    return message;
  }

  public async listMessages(
    user: CommunicationUser,
    input: {
      channelId?: string;
      conversationId?: string;
      limit?: number;
      cursor?: string;
    }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    if (Boolean(input.channelId) === Boolean(input.conversationId)) {
      throw AppError.badRequest("Exactly one of channelId or conversationId is required.");
    }
    if (input.channelId) {
      await communicationAuth.assertChannelAccess(user, input.channelId);
    } else {
      await communicationAuth.assertConversationMember(user, input.conversationId!);
    }

    let cursorFilter: Prisma.MessageWhereInput = {};
    if (input.cursor) {
      const cursorMessage = await prisma.message.findFirst({
        where: {
          id: input.cursor,
          organizationId,
          ...(input.channelId ? { channelId: input.channelId } : { conversationId: input.conversationId }),
        },
        select: { createdAt: true, id: true },
      });
      if (!cursorMessage) {
        throw AppError.notFound("Message cursor not found.");
      }
      cursorFilter = {
        OR: [
          { createdAt: { lt: cursorMessage.createdAt } },
          { createdAt: cursorMessage.createdAt, id: { lt: cursorMessage.id } },
        ],
      };
    }

    const messages = await prisma.message.findMany({
      where: {
        organizationId,
        deletedAt: null,
        ...(input.channelId ? { channelId: input.channelId } : { conversationId: input.conversationId }),
        ...cursorFilter,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit ?? 50,
      include: communicationMessageInclude,
    });

    return { data: messages.reverse(), nextCursor: messages.length ? messages[0].id : null };
  }

  public async editMessage(user: CommunicationUser, messageId: string, content: string) {
    const message = await prisma.message.findFirst({
      where: { id: messageId, organizationId: user.organizationId ?? undefined },
      select: communicationMessageResourceSelect,
    });
    if (!message) {
      throw AppError.notFound("Message not found.");
    }
    await communicationAuth.assertCanModifyMessage(user, message, "edit");
    return prisma.message.update({
      where: { id: message.id },
      data: { content, editedAt: new Date() },
      include: communicationMessageInclude,
    });
  }

  public async deleteMessage(user: CommunicationUser, messageId: string): Promise<unknown>;
  public async deleteMessage(params: {
    organizationId: string;
    userId: string;
    messageId: string;
    userRole?: string;
  }): Promise<MessageDeleteEventPayload>;
  public async deleteMessage(
    first: CommunicationUser | {
      organizationId: string;
      userId: string;
      messageId: string;
      userRole?: string;
    },
    messageId?: string
  ) {
    if ("userId" in first && messageId) {
      const message = await prisma.message.findFirst({
        where: { id: messageId, organizationId: first.organizationId ?? undefined },
        select: communicationMessageResourceSelect,
      });
      if (!message) {
        throw AppError.notFound("Message not found.");
      }
      await communicationAuth.assertCanModifyMessage(first, message, "delete");
      return prisma.message.update({
        where: { id: message.id },
        data: { deletedAt: new Date() },
        include: communicationMessageInclude,
      });
    }
    return this.deleteLegacyMessage(first as {
      organizationId: string;
      userId: string;
      messageId: string;
      userRole?: string;
    });
  }

  /**
   * Persists a newly sent message in PostgreSQL using Prisma.
   * Guarantees tenant isolation, recipient validation, and triggers notifications.
   */
  private async sendLegacyMessage(params: {
    organizationId: string;
    senderId: string;
    receiverId?: string;
    channel?: string;
    content: string;
    clientMessageId?: string;
    mentionedUserIds?: string[];
  }): Promise<MessageNewPayload> {
    const parsed = messageSendSchema.safeParse({
      receiverId: params.receiverId,
      channel: params.channel,
      content: params.content,
      clientMessageId: params.clientMessageId,
      mentionedUserIds: params.mentionedUserIds,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid message payload",
        400,
        parsed.error.errors
      );
    }

    const { receiverId, channel, content, clientMessageId, mentionedUserIds } = parsed.data;

    let type: "DIRECT" | "CHANNEL";
    let normalizedChannel: string | null = null;
    let validatedReceiverId: string | null = null;

    if (receiverId) {
      type = "DIRECT";
      const recipient = await prisma.user.findUnique({
        where: { id: receiverId },
        select: { id: true, organizationId: true, isActive: true },
      });

      if (!recipient) {
        throw new AppError(ErrorCode.USER_NOT_FOUND, "Recipient user not found", 404);
      }

      if (recipient.organizationId !== params.organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "Cannot send direct message to user in a different organization",
          403
        );
      }

      if (!recipient.isActive) {
        throw new AppError(ErrorCode.BAD_REQUEST, "Recipient user account is inactive", 400);
      }

      validatedReceiverId = recipient.id;
    } else if (channel) {
      type = "CHANNEL";
      normalizedChannel = channel.toLowerCase();
    } else {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        "Provide either receiverId or channel",
        400
      );
    }

    // Validate mentioned users belong to the exact same organization
    const validatedMentionedUserIds: string[] = [];
    if (mentionedUserIds && mentionedUserIds.length > 0) {
      const validUsers = await prisma.user.findMany({
        where: {
          id: { in: mentionedUserIds },
          organizationId: params.organizationId,
          isActive: true,
        },
        select: { id: true },
      });
      validatedMentionedUserIds.push(...validUsers.map((u) => u.id));
    }

    // Persist to database FIRST
    const created = await prisma.teamMessage.create({
      data: {
        organizationId: params.organizationId,
        senderId: params.senderId,
        receiverId: validatedReceiverId,
        channel: normalizedChannel,
        content,
        type,
        mentionedUserIds: validatedMentionedUserIds,
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
        receiver: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });

    const senderName = created.sender?.name || "Team Member";

    // 1. Direct message notification to recipient
    if (validatedReceiverId && validatedReceiverId !== params.senderId) {
      try {
        await createNotification({
          organizationId: params.organizationId,
          userId: validatedReceiverId,
          title: `Direct message from ${senderName}`,
          message: content.length > 100 ? `${content.substring(0, 97)}...` : content,
          type: "INFO",
          priority: "normal",
          entityType: "MESSAGE",
          entityId: created.id,
          deepLink: `/inbox/direct/${params.senderId}`,
          category: "COMMUNICATION",
          action: "DIRECT_MESSAGE",
          actorId: params.senderId,
          actorName: senderName,
          groupKey: `dm_${params.senderId}`,
          metadata: { messageId: created.id, senderId: params.senderId },
        });
      } catch (err) {
        logger.warn({ err, messageId: created.id }, "Failed to send direct message notification");
      }
    }

    // 2. Mention notifications
    for (const mentionedId of validatedMentionedUserIds) {
      if (mentionedId !== params.senderId) {
        try {
          await createNotification({
            organizationId: params.organizationId,
            userId: mentionedId,
            title: `${senderName} mentioned you`,
            message: content.length > 100 ? `${content.substring(0, 97)}...` : content,
            type: "INFO",
            priority: "normal",
            entityType: "MESSAGE",
            entityId: created.id,
            deepLink: normalizedChannel
              ? `/inbox/channels/${normalizedChannel}?messageId=${created.id}`
              : `/inbox/direct/${params.senderId}`,
            category: "COMMUNICATION",
            action: "MENTION",
            actorId: params.senderId,
            actorName: senderName,
            metadata: { messageId: created.id, channel: normalizedChannel },
          });
        } catch (err) {
          logger.warn({ err, messageId: created.id, mentionedId }, "Failed to send mention notification");
        }
      }
    }

    return {
      id: created.id,
      organizationId: created.organizationId,
      senderId: created.senderId,
      receiverId: created.receiverId,
      channel: created.channel,
      content: created.content,
      type: created.type,
      parentMessageId: created.parentMessageId,
      isEdited: created.isEdited,
      mentionedUserIds: created.mentionedUserIds,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
      clientMessageId,
      sender: created.sender
        ? {
            id: created.sender.id,
            name: created.sender.name,
            email: created.sender.email,
            avatarUrl: created.sender.avatarUrl,
          }
        : undefined,
      receiver: created.receiver
        ? {
            id: created.receiver.id,
            name: created.receiver.name,
            email: created.receiver.email,
            avatarUrl: created.receiver.avatarUrl,
          }
        : null,
      reactions: [],
      readBy: [],
    };
  }

  /**
   * Replies to an existing thread in PostgreSQL using Prisma.
   * Enforces parent message validity, tenant boundary, and triggers notifications.
   */
  public async replyToThread(params: {
    organizationId: string;
    senderId: string;
    parentMessageId: string;
    content: string;
    clientMessageId?: string;
    mentionedUserIds?: string[];
  }): Promise<ThreadReplyBroadcastPayload> {
    const parsed = threadReplySchema.safeParse({
      parentMessageId: params.parentMessageId,
      content: params.content,
      clientMessageId: params.clientMessageId,
      mentionedUserIds: params.mentionedUserIds,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid thread reply payload",
        400,
        parsed.error.errors
      );
    }

    const { parentMessageId, content, clientMessageId, mentionedUserIds } = parsed.data;

    // Fetch parent message
    const parent = await prisma.teamMessage.findUnique({
      where: { id: parentMessageId },
      include: {
        sender: {
          select: { id: true, name: true, email: true },
        },
        threadReplies: {
          select: { senderId: true },
        },
      },
    });

    if (!parent) {
      throw new AppError(ErrorCode.NOT_FOUND, "Parent message not found", 404);
    }

    if (parent.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot reply to message from another organization",
        403
      );
    }

    // Direct message authorization check
    if (parent.type === "DIRECT") {
      const isParticipant =
        parent.senderId === params.senderId || parent.receiverId === params.senderId;
      if (!isParticipant) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this conversation",
          403
        );
      }
    }

    // Validate mentioned users
    const validatedMentionedUserIds: string[] = [];
    if (mentionedUserIds && mentionedUserIds.length > 0) {
      const validUsers = await prisma.user.findMany({
        where: {
          id: { in: mentionedUserIds },
          organizationId: params.organizationId,
          isActive: true,
        },
        select: { id: true },
      });
      validatedMentionedUserIds.push(...validUsers.map((u) => u.id));
    }

    // Persist the reply in PostgreSQL FIRST
    const reply = await prisma.teamMessage.create({
      data: {
        organizationId: params.organizationId,
        senderId: params.senderId,
        receiverId: parent.receiverId,
        channel: parent.channel,
        content,
        type: parent.type,
        parentMessageId: parent.id,
        mentionedUserIds: validatedMentionedUserIds,
      },
      include: {
        sender: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        receiver: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    const senderName = reply.sender?.name || "Team Member";

    // 1. Thread reply notification to parent author
    if (parent.senderId !== params.senderId) {
      try {
        await createNotification({
          organizationId: params.organizationId,
          userId: parent.senderId,
          title: `New reply from ${senderName}`,
          message: content.length > 100 ? `${content.substring(0, 97)}...` : content,
          type: "INFO",
          priority: "normal",
          entityType: "MESSAGE",
          entityId: reply.id,
          deepLink: parent.channel
            ? `/inbox/channels/${parent.channel}?threadId=${parent.id}`
            : `/inbox/direct/${params.senderId}`,
          category: "COMMUNICATION",
          action: "THREAD_REPLY",
          actorId: params.senderId,
          actorName: senderName,
          groupKey: `thread_${parent.id}`,
          metadata: { parentMessageId: parent.id, messageId: reply.id, channel: parent.channel },
        });
      } catch (err) {
        logger.warn({ err, replyId: reply.id }, "Failed to send thread reply notification to parent author");
      }
    }

    // 2. Thread reply notification to other thread participants
    const otherParticipants = Array.from(
      new Set(
        (parent.threadReplies || [])
          .map((r) => r.senderId)
          .filter((id) => id !== params.senderId && id !== parent.senderId)
      )
    );

    for (const participantId of otherParticipants) {
      try {
        await createNotification({
          organizationId: params.organizationId,
          userId: participantId,
          title: `${senderName} also replied in thread`,
          message: content.length > 100 ? `${content.substring(0, 97)}...` : content,
          type: "INFO",
          priority: "normal",
          entityType: "MESSAGE",
          entityId: reply.id,
          deepLink: parent.channel
            ? `/inbox/channels/${parent.channel}?threadId=${parent.id}`
            : `/inbox/direct/${params.senderId}`,
          category: "COMMUNICATION",
          action: "THREAD_REPLY",
          actorId: params.senderId,
          actorName: senderName,
          groupKey: `thread_${parent.id}`,
          metadata: { parentMessageId: parent.id, messageId: reply.id, channel: parent.channel },
        });
      } catch (err) {
        logger.warn({ err, replyId: reply.id, participantId }, "Failed to notify thread participant");
      }
    }

    // 3. Mentions in thread reply
    for (const mentionedId of validatedMentionedUserIds) {
      if (mentionedId !== params.senderId && mentionedId !== parent.senderId) {
        try {
          await createNotification({
            organizationId: params.organizationId,
            userId: mentionedId,
            title: `${senderName} mentioned you in a thread`,
            message: content.length > 100 ? `${content.substring(0, 97)}...` : content,
            type: "INFO",
            priority: "normal",
            entityType: "MESSAGE",
            entityId: reply.id,
            deepLink: parent.channel
              ? `/inbox/channels/${parent.channel}?threadId=${parent.id}`
              : `/inbox/direct/${params.senderId}`,
            category: "COMMUNICATION",
            action: "MENTION",
            actorId: params.senderId,
            actorName: senderName,
            metadata: { parentMessageId: parent.id, messageId: reply.id },
          });
        } catch (err) {
          logger.warn({ err, replyId: reply.id, mentionedId }, "Failed to notify mentioned user in thread");
        }
      }
    }

    return {
      id: reply.id,
      parentMessageId: parent.id,
      organizationId: reply.organizationId,
      senderId: reply.senderId,
      receiverId: reply.receiverId,
      channel: reply.channel,
      content: reply.content,
      type: reply.type,
      isEdited: reply.isEdited,
      mentionedUserIds: reply.mentionedUserIds,
      createdAt: reply.createdAt,
      updatedAt: reply.updatedAt,
      clientMessageId,
      sender: reply.sender
        ? {
            id: reply.sender.id,
            name: reply.sender.name,
            email: reply.sender.email,
            avatarUrl: reply.sender.avatarUrl,
          }
        : undefined,
      receiver: reply.receiver
        ? {
            id: reply.receiver.id,
            name: reply.receiver.name,
            email: reply.receiver.email,
            avatarUrl: reply.receiver.avatarUrl,
          }
        : null,
      reactions: [],
      readBy: [],
    };
  }

  /**
   * Fetches replies for a specific parent thread message.
   */
  public async getThreadReplies(params: {
    organizationId: string;
    userId: string;
    parentMessageId: string;
    limit?: number;
    offset?: number;
  }): Promise<ThreadReplyBroadcastPayload[]> {
    const { organizationId, userId, parentMessageId, limit = 50, offset = 0 } = params;

    const parent = await prisma.teamMessage.findUnique({
      where: { id: parentMessageId },
    });

    if (!parent) {
      throw new AppError(ErrorCode.NOT_FOUND, "Parent message not found", 404);
    }

    if (parent.organizationId !== organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot access thread from another organization",
        403
      );
    }

    if (parent.type === "DIRECT") {
      const isParticipant =
        parent.senderId === userId || parent.receiverId === userId;
      if (!isParticipant) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          "You are not a participant in this conversation",
          403
        );
      }
    }

    const replies = await prisma.teamMessage.findMany({
      where: {
        organizationId,
        parentMessageId,
      },
      orderBy: { createdAt: "asc" },
      take: limit,
      skip: offset,
      include: {
        sender: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        receiver: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        reactions: true,
        reads: {
          select: { userId: true },
        },
      },
    });

    return replies.map((r) => {
      // Group reactions by emoji
      const reactionMap = new Map<string, { emoji: string; count: number; users: string[] }>();
      for (const rx of (r.reactions || [])) {
        const existing = reactionMap.get(rx.emoji) || { emoji: rx.emoji, count: 0, users: [] };
        existing.count += 1;
        existing.users.push(rx.userId);
        reactionMap.set(rx.emoji, existing);
      }

      return {
        id: r.id,
        parentMessageId: parent.id,
        organizationId: r.organizationId,
        senderId: r.senderId,
        receiverId: r.receiverId,
        channel: r.channel,
        content: r.content,
        type: r.type,
        isEdited: r.isEdited,
        mentionedUserIds: r.mentionedUserIds,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        sender: r.sender
          ? {
              id: r.sender.id,
              name: r.sender.name,
              email: r.sender.email,
              avatarUrl: r.sender.avatarUrl,
            }
          : undefined,
        receiver: r.receiver
          ? {
              id: r.receiver.id,
              name: r.receiver.name,
              email: r.receiver.email,
              avatarUrl: r.receiver.avatarUrl,
            }
          : null,
        reactions: Array.from(reactionMap.values()),
        readBy: (r.reads || []).map((rd: any) => rd.userId),
      };
    });
  }

  /**
   * Handles explicit mention events, validating authorization and triggering the notification subsystem.
   */
  public async handleMention(params: {
    organizationId: string;
    senderId: string;
    messageId: string;
    mentionedUserId: string;
  }): Promise<MentionBroadcastPayload> {
    const parsed = mentionNewSchema.safeParse({
      messageId: params.messageId,
      mentionedUserId: params.mentionedUserId,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid mention payload",
        400,
        parsed.error.errors
      );
    }

    const message = await prisma.teamMessage.findUnique({
      where: { id: parsed.data.messageId },
      include: {
        sender: { select: { id: true, name: true } },
      },
    });

    if (!message) {
      throw new AppError(ErrorCode.NOT_FOUND, "Message not found", 404);
    }

    if (message.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot access message from another organization",
        403
      );
    }

    // Direct message check
    if (message.type === "DIRECT") {
      const isParticipant =
        message.senderId === params.senderId || message.receiverId === params.senderId;
      if (!isParticipant) {
        throw new AppError(ErrorCode.FORBIDDEN, "Unauthorized access to direct message", 403);
      }
    }

    // Validate mentioned user
    const mentionedUser = await prisma.user.findUnique({
      where: { id: parsed.data.mentionedUserId },
      select: { id: true, organizationId: true, isActive: true },
    });

    if (!mentionedUser || mentionedUser.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Mentioned user does not belong to your organization",
        403
      );
    }

    if (!mentionedUser.isActive) {
      throw new AppError(ErrorCode.BAD_REQUEST, "Mentioned user account is inactive", 400);
    }

    const senderName = message.sender?.name || "Team Member";

    // Trigger existing notification pipeline
    await createNotification({
      organizationId: params.organizationId,
      userId: mentionedUser.id,
      title: `${senderName} mentioned you`,
      message: message.content.length > 100 ? `${message.content.substring(0, 97)}...` : message.content,
      type: "INFO",
      priority: "normal",
      entityType: "MESSAGE",
      entityId: message.id,
      deepLink: message.channel
        ? `/inbox/channels/${message.channel}?messageId=${message.id}`
        : `/inbox/direct/${params.senderId}`,
      category: "COMMUNICATION",
      action: "MENTION",
      actorId: params.senderId,
      actorName: senderName,
      metadata: { messageId: message.id, channel: message.channel },
    });

    return {
      messageId: message.id,
      parentMessageId: message.parentMessageId,
      organizationId: params.organizationId,
      senderId: params.senderId,
      senderName,
      mentionedUserId: mentionedUser.id,
      channel: message.channel,
      receiverId: message.receiverId,
      contentPreview: message.content.length > 100 ? `${message.content.substring(0, 97)}...` : message.content,
      createdAt: new Date(),
    };
  }

  /**
   * Marks a message as read in PostgreSQL using Prisma idempotently.
   */
  public async markMessageRead(params: {
    organizationId: string;
    userId: string;
    messageId: string;
  }): Promise<MessageReadBroadcastPayload> {
    const message = await prisma.teamMessage.findUnique({
      where: { id: params.messageId },
    });

    if (!message) {
      throw new AppError(ErrorCode.NOT_FOUND, "Message not found", 404);
    }

    if (message.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot access message from another organization",
        403
      );
    }

    if (message.type === "DIRECT") {
      const isParticipant =
        message.senderId === params.userId || message.receiverId === params.userId;
      if (!isParticipant) {
        throw new AppError(ErrorCode.FORBIDDEN, "Unauthorized access to direct message", 403);
      }
    }

    const reader = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { name: true },
    });

    // Idempotent upsert in PostgreSQL FIRST
    const read = await prisma.teamMessageRead.upsert({
      where: {
        messageId_userId: {
          messageId: params.messageId,
          userId: params.userId,
        },
      },
      create: {
        messageId: params.messageId,
        userId: params.userId,
        organizationId: params.organizationId,
        readAt: new Date(),
      },
      update: {
        readAt: new Date(),
      },
    });

    return {
      readerId: params.userId,
      readerName: reader?.name || "Team Member",
      organizationId: params.organizationId,
      messageId: message.id,
      channel: message.channel,
      receiverId: message.receiverId,
      readAt: read.readAt,
    };
  }

  /**
   * Marks all messages in a channel or direct chat as read for the user.
   */
  public async markAllMessagesRead(params: {
    organizationId: string;
    userId: string;
    channel?: string;
    peerUserId?: string;
  }): Promise<{ count: number; readAt: Date }> {
    const { organizationId, userId, channel, peerUserId } = params;

    if (!channel && !peerUserId) {
      throw new AppError(ErrorCode.BAD_REQUEST, "channel or peerUserId required", 400);
    }

    let unreadMessages: Array<{ id: string }> = [];

    if (peerUserId) {
      const peer = await prisma.user.findUnique({
        where: { id: peerUserId },
        select: { id: true, organizationId: true },
      });

      if (!peer || peer.organizationId !== organizationId) {
        throw new AppError(ErrorCode.CROSS_TENANT_FORBIDDEN, "Peer user not in your organization", 403);
      }

      unreadMessages = await prisma.teamMessage.findMany({
        where: {
          organizationId,
          type: "DIRECT",
          senderId: peerUserId,
          receiverId: userId,
          reads: {
            none: { userId },
          },
        },
        select: { id: true },
      });
    } else if (channel) {
      const normalizedChannel = channel.trim().toLowerCase();
      unreadMessages = await prisma.teamMessage.findMany({
        where: {
          organizationId,
          type: "CHANNEL",
          channel: normalizedChannel,
          senderId: { not: userId },
          reads: {
            none: { userId },
          },
        },
        select: { id: true },
      });
    }

    const now = new Date();
    if (unreadMessages.length > 0) {
      await prisma.teamMessageRead.createMany({
        data: unreadMessages.map((m) => ({
          messageId: m.id,
          userId,
          organizationId,
          readAt: now,
        })),
        skipDuplicates: true,
      });
    }

    return { count: unreadMessages.length, readAt: now };
  }

  /**
   * Computes the unread message count for a user in a channel or direct conversation.
   */
  public async getUnreadCount(params: {
    organizationId: string;
    userId: string;
    channel?: string;
    peerUserId?: string;
  }): Promise<number> {
    const { organizationId, userId, channel, peerUserId } = params;

    if (peerUserId) {
      return prisma.teamMessage.count({
        where: {
          organizationId,
          type: "DIRECT",
          senderId: peerUserId,
          receiverId: userId,
          reads: {
            none: { userId },
          },
        },
      });
    }

    if (channel) {
      const normalizedChannel = channel.trim().toLowerCase();
      return prisma.teamMessage.count({
        where: {
          organizationId,
          type: "CHANNEL",
          channel: normalizedChannel,
          senderId: { not: userId },
          reads: {
            none: { userId },
          },
        },
      });
    }

    // Total unread messages across organization for the user
    const directUnread = await prisma.teamMessage.count({
      where: {
        organizationId,
        type: "DIRECT",
        receiverId: userId,
        reads: {
          none: { userId },
        },
      },
    });

    const channelUnread = await prisma.teamMessage.count({
      where: {
        organizationId,
        type: "CHANNEL",
        senderId: { not: userId },
        reads: {
          none: { userId },
        },
      },
    });

    return directUnread + channelUnread;
  }

  /**
   * Reconnect recovery: retrieves missed messages, thread replies, and unread counts since a given timestamp.
   */
  public async syncMissedMessages(params: {
    organizationId: string;
    userId: string;
    since: Date | string;
    channel?: string;
    peerUserId?: string;
  }): Promise<RecoverySyncResponsePayload> {
    const parsed = recoverySyncSchema.safeParse({
      since: params.since,
      channel: params.channel,
      peerUserId: params.peerUserId,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid sync parameters",
        400,
        parsed.error.errors
      );
    }

    const { since, channel, peerUserId } = parsed.data;
    const sinceDate = new Date(since);

    let whereClause: any = {
      organizationId: params.organizationId,
      createdAt: { gte: sinceDate },
    };

    if (peerUserId) {
      const peer = await prisma.user.findUnique({
        where: { id: peerUserId },
        select: { id: true, organizationId: true },
      });

      if (!peer || peer.organizationId !== params.organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "Peer user does not belong to your organization",
          403
        );
      }

      whereClause = {
        ...whereClause,
        type: "DIRECT",
        OR: [
          { senderId: params.userId, receiverId: peerUserId },
          { senderId: peerUserId, receiverId: params.userId },
        ],
      };
    } else if (channel) {
      const normalizedChannel = channel.trim().toLowerCase();
      whereClause = {
        ...whereClause,
        type: "CHANNEL",
        channel: normalizedChannel,
      };
    } else {
      // Direct messages to this user OR user's sent messages
      whereClause = {
        ...whereClause,
        OR: [
          { senderId: params.userId },
          { receiverId: params.userId },
        ],
      };
    }

    const messages = await prisma.teamMessage.findMany({
      where: whereClause,
      orderBy: { createdAt: "asc" },
      include: {
        sender: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        receiver: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        reactions: true,
        reads: {
          select: { userId: true },
        },
      },
    });

    const unreadCount = await this.getUnreadCount({
      organizationId: params.organizationId,
      userId: params.userId,
      channel,
      peerUserId,
    });

    const transformedMessages: MessageNewPayload[] = messages.map((m) => {
      const reactionMap = new Map<string, { emoji: string; count: number; users: string[] }>();
      for (const rx of (m.reactions || [])) {
        const existing = reactionMap.get(rx.emoji) || { emoji: rx.emoji, count: 0, users: [] };
        existing.count += 1;
        existing.users.push(rx.userId);
        reactionMap.set(rx.emoji, existing);
      }

      return {
        id: m.id,
        organizationId: m.organizationId,
        senderId: m.senderId,
        receiverId: m.receiverId,
        channel: m.channel,
        content: m.content,
        type: m.type,
        parentMessageId: m.parentMessageId,
        isEdited: m.isEdited,
        mentionedUserIds: m.mentionedUserIds,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
        sender: m.sender
          ? {
              id: m.sender.id,
              name: m.sender.name,
              email: m.sender.email,
              avatarUrl: m.sender.avatarUrl,
            }
          : undefined,
        receiver: m.receiver
          ? {
              id: m.receiver.id,
              name: m.receiver.name,
              email: m.receiver.email,
              avatarUrl: m.receiver.avatarUrl,
            }
          : null,
        reactions: Array.from(reactionMap.values()),
        readBy: (m.reads || []).map((rd: any) => rd.userId),
      };
    });

    return {
      messages: transformedMessages,
      unreadCount,
      syncedAt: new Date(),
    };
  }

  /**
   * Updates an existing message after verifying ownership and tenant boundary.
   */
  public async updateMessage(params: {
    organizationId: string;
    userId: string;
    messageId: string;
    content: string;
    userRole?: string;
  }): Promise<MessageUpdateBroadcastPayload> {
    const parsed = messageUpdateSchema.safeParse({
      messageId: params.messageId,
      content: params.content,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid message update payload",
        400,
        parsed.error.errors
      );
    }

    const existing = await prisma.teamMessage.findUnique({
      where: { id: parsed.data.messageId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "Message not found", 404);
    }

    if (existing.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot access message belonging to another organization",
        403
      );
    }

    const isSender = existing.senderId === params.userId;
    const roleUpper = params.userRole?.toUpperCase() || "";
    const isAdmin = roleUpper === "ADMIN" || roleUpper === "SUPERADMIN" || roleUpper === "CEO";

    if (!isSender && !isAdmin) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        "You do not have permission to edit this message",
        403
      );
    }

    // Persist update in database FIRST
    const updated = await prisma.teamMessage.update({
      where: { id: parsed.data.messageId },
      data: {
        content: parsed.data.content,
        isEdited: true,
      },
      include: {
        sender: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
        receiver: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });

    return {
      id: updated.id,
      organizationId: updated.organizationId,
      senderId: updated.senderId,
      receiverId: updated.receiverId,
      channel: updated.channel,
      content: updated.content,
      type: updated.type,
      parentMessageId: updated.parentMessageId,
      isEdited: true,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
      sender: updated.sender
        ? {
            id: updated.sender.id,
            name: updated.sender.name,
            email: updated.sender.email,
            avatarUrl: updated.sender.avatarUrl,
          }
        : undefined,
      receiver: updated.receiver
        ? {
            id: updated.receiver.id,
            name: updated.receiver.name,
            email: updated.receiver.email,
            avatarUrl: updated.receiver.avatarUrl,
          }
        : null,
    };
  }

  /**
   * Deletes an existing message after verifying ownership and tenant boundary.
   */
  private async deleteLegacyMessage(params: {
    organizationId: string;
    userId: string;
    messageId: string;
    userRole?: string;
  }): Promise<MessageDeleteEventPayload> {
    const parsed = messageDeleteSchema.safeParse({
      messageId: params.messageId,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid message delete payload",
        400,
        parsed.error.errors
      );
    }

    const existing = await prisma.teamMessage.findUnique({
      where: { id: parsed.data.messageId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "Message not found", 404);
    }

    if (existing.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot access message belonging to another organization",
        403
      );
    }

    const isSender = existing.senderId === params.userId;
    const roleUpper = params.userRole?.toUpperCase() || "";
    const isAdmin = roleUpper === "ADMIN" || roleUpper === "SUPERADMIN" || roleUpper === "CEO";

    if (!isSender && !isAdmin) {
      throw new AppError(
        ErrorCode.FORBIDDEN,
        "You do not have permission to delete this message",
        403
      );
    }

    // Persist deletion in database FIRST
    await prisma.teamMessage.delete({
      where: { id: parsed.data.messageId },
    });

    return {
      messageId: existing.id,
      organizationId: existing.organizationId,
      channel: existing.channel,
      receiverId: existing.receiverId,
      senderId: existing.senderId,
      deletedAt: new Date(),
    };
  }

  /**
   * Fetches messages for a channel or direct conversation within an organization.
   */
  public async getMessages(params: {
    organizationId: string;
    userId: string;
    receiverId?: string;
    channel?: string;
    limit?: number;
    offset?: number;
  }) {
    const { organizationId, userId, receiverId, channel, limit = 50, offset = 0 } = params;

    if (!receiverId && !channel) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        "receiverId or channel query parameter required",
        400
      );
    }

    if (receiverId) {
      const otherUser = await prisma.user.findUnique({
        where: { id: receiverId },
        select: { id: true, organizationId: true },
      });

      if (!otherUser || otherUser.organizationId !== organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "User does not belong to your organization",
          403
        );
      }

      return prisma.teamMessage.findMany({
        where: {
          organizationId,
          type: "DIRECT",
          parentMessageId: null, // Return top-level messages by default
          OR: [
            { senderId: userId, receiverId },
            { senderId: receiverId, receiverId: userId },
          ],
        },
        orderBy: { createdAt: "asc" },
        take: limit,
        skip: offset,
        include: {
          sender: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
          receiver: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
          reactions: true,
          reads: {
            select: { userId: true },
          },
          _count: {
            select: { threadReplies: true },
          },
        },
      });
    }

    // Channel messages
    const normalizedChannel = channel!.trim().toLowerCase();
    return prisma.teamMessage.findMany({
      where: {
        organizationId,
        type: "CHANNEL",
        channel: normalizedChannel,
        parentMessageId: null, // Return top-level messages
      },
      orderBy: { createdAt: "asc" },
      take: limit,
      skip: offset,
      include: {
        sender: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        receiver: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
        reactions: true,
        reads: {
          select: { userId: true },
        },
        _count: {
          select: { threadReplies: true },
        },
      },
    });
  }

  /**
   * Adds an emoji reaction to a message, persisting to PostgreSQL and enforcing tenant boundary.
   */
  public async addReaction(params: {
    organizationId: string;
    userId: string;
    messageId: string;
    emoji: string;
  }): Promise<ReactionBroadcastPayload> {
    const parsed = reactionAddSchema.safeParse({
      messageId: params.messageId,
      emoji: params.emoji,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid reaction payload",
        400,
        parsed.error.errors
      );
    }

    const message = await prisma.teamMessage.findUnique({
      where: { id: parsed.data.messageId },
      select: {
        id: true,
        organizationId: true,
        channel: true,
        receiverId: true,
        senderId: true,
      },
    });

    if (!message) {
      throw new AppError(ErrorCode.NOT_FOUND, "Message not found", 404);
    }

    if (message.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot react to message from another organization",
        403
      );
    }

    // Persist reaction idempotently
    const reaction = await prisma.teamMessageReaction.upsert({
      where: {
        messageId_userId_emoji: {
          messageId: parsed.data.messageId,
          userId: params.userId,
          emoji: parsed.data.emoji,
        },
      },
      create: {
        messageId: parsed.data.messageId,
        userId: params.userId,
        organizationId: params.organizationId,
        emoji: parsed.data.emoji,
      },
      update: {},
    });

    return {
      messageId: message.id,
      userId: params.userId,
      organizationId: params.organizationId,
      emoji: reaction.emoji,
      action: "added",
      channel: message.channel,
      receiverId: message.receiverId,
      senderId: message.senderId,
      createdAt: reaction.createdAt,
    };
  }

  /**
   * Removes an emoji reaction from a message.
   */
  public async removeReaction(params: {
    organizationId: string;
    userId: string;
    messageId: string;
    emoji: string;
  }): Promise<ReactionBroadcastPayload> {
    const parsed = reactionRemoveSchema.safeParse({
      messageId: params.messageId,
      emoji: params.emoji,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid reaction payload",
        400,
        parsed.error.errors
      );
    }

    const message = await prisma.teamMessage.findUnique({
      where: { id: parsed.data.messageId },
      select: {
        id: true,
        organizationId: true,
        channel: true,
        receiverId: true,
        senderId: true,
      },
    });

    if (!message) {
      throw new AppError(ErrorCode.NOT_FOUND, "Message not found", 404);
    }

    if (message.organizationId !== params.organizationId) {
      throw new AppError(
        ErrorCode.CROSS_TENANT_FORBIDDEN,
        "Cannot access message from another organization",
        403
      );
    }

    await prisma.teamMessageReaction.deleteMany({
      where: {
        messageId: parsed.data.messageId,
        userId: params.userId,
        emoji: parsed.data.emoji,
        organizationId: params.organizationId,
      },
    });

    return {
      messageId: message.id,
      userId: params.userId,
      organizationId: params.organizationId,
      emoji: parsed.data.emoji,
      action: "removed",
      channel: message.channel,
      receiverId: message.receiverId,
      senderId: message.senderId,
    };
  }
}

export const messageService = new MessageService();
