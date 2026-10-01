import { prisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import {
  messageSendSchema,
  messageUpdateSchema,
  messageDeleteSchema,
  reactionAddSchema,
  reactionRemoveSchema,
  MessageNewPayload,
  MessageUpdateBroadcastPayload,
  MessageDeleteEventPayload,
  ReactionBroadcastPayload,
} from "../../contracts/realtimeCommunication.contract";

export class MessageService {
  /**
   * Persists a newly sent message in PostgreSQL using Prisma.
   * Guarantees tenant isolation and recipient validation.
   */
  public async sendMessage(params: {
    organizationId: string;
    senderId: string;
    receiverId?: string;
    channel?: string;
    content: string;
    clientMessageId?: string;
  }): Promise<MessageNewPayload> {
    const parsed = messageSendSchema.safeParse({
      receiverId: params.receiverId,
      channel: params.channel,
      content: params.content,
      clientMessageId: params.clientMessageId,
    });

    if (!parsed.success) {
      throw new AppError(
        ErrorCode.VALIDATION_ERROR,
        parsed.error.errors[0]?.message || "Invalid message payload",
        400,
        parsed.error.errors
      );
    }

    const { receiverId, channel, content, clientMessageId } = parsed.data;

    let type: "DIRECT" | "CHANNEL";
    let normalizedChannel: string | null = null;
    let validatedReceiverId: string | null = null;

    if (receiverId) {
      type = "DIRECT";
      // Validate recipient belongs to the exact same organization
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

    // Persist to database FIRST
    const created = await prisma.teamMessage.create({
      data: {
        organizationId: params.organizationId,
        senderId: params.senderId,
        receiverId: validatedReceiverId,
        channel: normalizedChannel,
        content,
        type,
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
      id: created.id,
      organizationId: created.organizationId,
      senderId: created.senderId,
      receiverId: created.receiverId,
      channel: created.channel,
      content: created.content,
      type: created.type,
      createdAt: created.createdAt,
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
      createdAt: updated.createdAt,
      updatedAt: new Date(),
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
  public async deleteMessage(params: {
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
      // Validate recipient belongs to the same organization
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
