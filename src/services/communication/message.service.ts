import { MessageLinkTargetType, MessageType, MessageVisibility, Prisma, ProjectMemberRole } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError, ErrorCode } from "../../shared/error";
import { CommunicationUser, communicationAuth } from "./communicationAuth.service";
import { createNotification } from "../notification.service";
import { ProjectContainerService } from "../projectContainer.service";
import { TaskService } from "../task.service";
import { getLeadById } from "../lead.service";
import { CentralizedPermissionService } from "../permission/centralizedPermission.service";
import { AuditEventService } from "../auditEvent.service";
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
  channel: { select: { id: true, name: true } },
  conversation: { select: { members: { select: { userId: true } } } },
  sender: { select: { id: true, name: true, email: true, avatarUrl: true } },
  attachments: {
    include: {
      file: { select: { id: true, fileName: true, fileType: true, fileSize: true } },
    },
  },
  reactions: { select: { emoji: true, userId: true } },
  mentions: {
    select: { id: true, userId: true, mentionType: true, createdAt: true },
  },
  _count: { select: { replies: { where: { deletedAt: null } } } },
  replies: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 1,
    select: { createdAt: true },
  },
} satisfies Prisma.MessageInclude;

const communicationMessageResourceSelect = {
  id: true,
  organizationId: true,
  senderId: true,
  channelId: true,
  conversationId: true,
  deletedAt: true,
  visibility: true,
} satisfies Prisma.MessageSelect;


export class MessageService {
  public async sendMessage(
    user: CommunicationUser,
    input: {
      channelId?: string;
      conversationId?: string;
      content: string;
      type?: "TEXT";
      attachments?: string[];
      parentMessageId?: string;
      mentions?: { userIds: string[]; types: Array<"CHANNEL" | "HERE"> };
      visibility?: "INTERNAL" | "CLIENT_VISIBLE";
    }
  ): Promise<unknown>;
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
      type?: "TEXT";
      attachments?: string[];
      parentMessageId?: string;
      mentions?: { userIds: string[]; types: Array<"CHANNEL" | "HERE"> };
      visibility?: "INTERNAL" | "CLIENT_VISIBLE";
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
      parentMessageId?: string;
      mentions?: { userIds: string[]; types: Array<"CHANNEL" | "HERE"> };
      visibility?: "INTERNAL" | "CLIENT_VISIBLE";
    }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    if (Boolean(input.channelId) === Boolean(input.conversationId)) {
      throw AppError.badRequest("Exactly one of channelId or conversationId is required.");
    }
    if (input.channelId) {
      const channel = await communicationAuth.assertChannelAccess(user, input.channelId, { requireWritable: true });
      const membership = await prisma.channelMember.findFirst({
        where: { channelId: channel.id, organizationId, userId: user.userId },
        select: {
          id: true,
          role: true,
        },
      });
      if (input.visibility === "CLIENT_VISIBLE" && channel.audience !== "CLIENT_SHARED") {
        throw AppError.badRequest("Client-visible messages require a client-shared channel.");
      }
    } else {
      await communicationAuth.assertConversationMember(user, input.conversationId!);
    }
    const parent = input.parentMessageId
      ? await this.assertParentMessage(user, input.parentMessageId, input.channelId, input.conversationId)
      : null;
    const mentions = await this.validateMentions(user, input.mentions, input.channelId, input.conversationId);

    if (input.attachments?.length) {
      const files = await prisma.fileUpload.findMany({
        where: { id: { in: input.attachments }, organizationId },
        select: { id: true, uploadedById: true, projectId: true },
      });
      if (files.length !== input.attachments.length) {
        throw AppError.notFound("File upload not found.");
      }
      await Promise.all(files.map((file) => this.assertFileUploadAccess(user, file)));
    }

    const message = await prisma.message.create({
      data: {
        organizationId,
        senderId: user.userId,
        channelId: input.channelId,
        conversationId: input.conversationId,
        parentMessageId: parent?.id,
        content: input.content,
        type: (input.type ?? "TEXT") as MessageType,
        visibility: (input.visibility ?? "INTERNAL") as MessageVisibility,
        attachments: input.attachments?.length
          ? {
            create: input.attachments.map((fileId) => ({
              organizationId,
              fileId,
              uploadedById: user.userId,
            })),
          }
          : undefined,
        mentions: mentions.length ? { create: mentions } : undefined,
      },
      include: communicationMessageInclude,
    });
    return this.toCommunicationMessage(message);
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
          parentMessageId: null,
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
        organizationId,
      };
    }

    const messages = await prisma.message.findMany({
      where: {
        organizationId,
        deletedAt: null,
        parentMessageId: null,
        ...(input.channelId ? { channelId: input.channelId } : { conversationId: input.conversationId }),
        ...cursorFilter,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit ?? 50,
      include: communicationMessageInclude,
    });

    return {
      data: messages.reverse().map((message) => this.toCommunicationMessage(message)),
      nextCursor: messages.length === (input.limit ?? 50) ? messages[0].id : null,
    };
  }

  public async searchMessages(
    user: CommunicationUser,
    input: { q: string; channelId?: string; conversationId?: string; limit: number; cursor?: string }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    if (input.channelId) await communicationAuth.assertChannelAccess(user, input.channelId);
    if (input.conversationId) await communicationAuth.assertConversationMember(user, input.conversationId);

    const searchScope: Prisma.MessageWhereInput = input.channelId
      ? { channel: { id: input.channelId, organizationId, archivedAt: null } }
      : input.conversationId
        ? { conversationId: input.conversationId }
        : {
          OR: [
            { channel: { organizationId, archivedAt: null, visibility: "PUBLIC" } },
            { channel: { organizationId, archivedAt: null, members: { some: { organizationId, userId: user.userId } } } },
            { conversation: { organizationId, members: { some: { organizationId, userId: user.userId } } } },
          ],
        };
    const cursor = input.cursor
      ? await prisma.message.findFirst({
        where: { id: input.cursor, organizationId, deletedAt: null, ...searchScope },
        select: { id: true, createdAt: true },
      })
      : null;
    if (input.cursor && !cursor) throw AppError.notFound("Message cursor not found.");

    const escapedQuery = input.q.replace(/[\\%_]/g, "\\$&");
    const messages = await prisma.message.findMany({
      where: {
        organizationId,
        deletedAt: null,
        ...searchScope,
        content: { contains: escapedQuery, mode: "insensitive" },
        ...(cursor
          ? { AND: [{ OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }] }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit,
      include: {
        ...communicationMessageInclude,
        channel: { select: { id: true, name: true } },
        conversation: { select: { id: true, name: true, members: { select: { userId: true } } } },
      },
    });

    return {
      data: messages.map((message) => ({
        ...this.toCommunicationMessage(message),
        channel: message.channel,
        conversation: message.conversation,
      })),
      nextCursor: messages.length === input.limit ? messages[messages.length - 1].id : null,
    };
  }

  public async editMessage(
    user: CommunicationUser,
    messageId: string,
    content: string,
    mentionInput: { userIds: string[]; types: Array<"CHANNEL" | "HERE"> } = { userIds: [], types: [] }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const message = await prisma.message.findFirst({
      where: { id: messageId, organizationId },
      select: communicationMessageResourceSelect,
    });
    if (!message) {
      throw AppError.notFound("Message not found.");
    }
    await communicationAuth.assertCanModifyMessage(user, message, "edit");
    const current = await prisma.message.findUniqueOrThrow({
      where: { id: message.id },
      select: { channelId: true, conversationId: true },
    });
    const mentions = await this.validateMentions(user, mentionInput, current.channelId ?? undefined, current.conversationId ?? undefined);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.messageMention.deleteMany({ where: { messageId: message.id, organizationId } });
      return tx.message.update({
        where: { id: message.id },
        data: {
          content,
          editedAt: new Date(),
          mentions: mentions.length ? { create: mentions } : undefined,
        },
        include: communicationMessageInclude,
      });
    });
    return this.toCommunicationMessage(updated);
  }

  private toCommunicationMessage(message: Prisma.MessageGetPayload<{ include: typeof communicationMessageInclude }>) {
    const reactionGroups = new Map<string, { emoji: string; count: number; users: string[] }>();
    for (const reaction of message.reactions) {
      const group = reactionGroups.get(reaction.emoji) ?? { emoji: reaction.emoji, count: 0, users: [] };
      group.count += 1;
      group.users.push(reaction.userId);
      reactionGroups.set(reaction.emoji, group);
    }
    return {
      ...message,
      channel: (message as any).channel?.name ?? null,
      memberUserIds: (message as any).conversation?.members?.map((m: any) => m.userId) ?? [],
      reactions: Array.from(reactionGroups.values()),
      replyCount: message._count.replies,
      lastReplyAt: message.replies[0]?.createdAt ?? null,
      mentions: message.mentions,
    };
  }

  private async assertParentMessage(
    user: CommunicationUser,
    parentMessageId: string,
    channelId?: string,
    conversationId?: string
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const parent = await prisma.message.findFirst({
      where: { id: parentMessageId, organizationId, deletedAt: null },
      select: { id: true, parentMessageId: true, channelId: true, conversationId: true },
    });
    if (!parent || parent.parentMessageId || parent.channelId !== (channelId ?? null) || parent.conversationId !== (conversationId ?? null)) {
      throw AppError.badRequest("Replies must target a top-level message in the same channel or conversation.");
    }
    return parent;
  }

  private async validateMentions(
    user: CommunicationUser,
    input: { userIds: string[]; types: Array<"CHANNEL" | "HERE"> } | undefined,
    channelId?: string,
    conversationId?: string
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const mentionInput = input ?? { userIds: [], types: [] };
    if (mentionInput.types.length && !channelId) {
      throw AppError.badRequest("CHANNEL and HERE mentions are only valid in channels.");
    }
    const userIds = Array.from(new Set(mentionInput.userIds));
    if (userIds.length) {
      const channel = channelId
        ? await prisma.channel.findFirst({
          where: { id: channelId, organizationId },
          select: { visibility: true },
        })
        : null;
      const mentionAccessWhere = channelId
        ? channel?.visibility === "PRIVATE"
          ? { channelMembers: { some: { channelId, organizationId } } }
          : {}
        : { conversationMembers: { some: { conversationId: conversationId!, organizationId } } };
      const users = await prisma.user.findMany({
        where: {
          id: { in: userIds },
          organizationId,
          ...mentionAccessWhere,
        },
        select: { id: true },
      });
      if (users.length !== userIds.length) {
        throw AppError.badRequest("All mentioned users must belong to and have access to the target.");
      }
    }
    return [
      ...userIds.map((userId) => ({ organizationId, userId, mentionType: "USER" as const })),
      ...mentionInput.types.map((mentionType) => ({ organizationId, userId: null, mentionType })),
    ];
  }

  public async sendReply(
    user: CommunicationUser,
    parentMessageId: string,
    input: { content: string; attachments: string[]; mentions: { userIds: string[]; types: Array<"CHANNEL" | "HERE"> } }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const parent = await prisma.message.findFirst({
      where: { id: parentMessageId, organizationId, deletedAt: null },
      select: { channelId: true, conversationId: true },
    });
    if (!parent) throw AppError.notFound("Message not found.");
    return this.sendMessage(user, {
      ...input,
      channelId: parent.channelId ?? undefined,
      conversationId: parent.conversationId ?? undefined,
      parentMessageId,
    });
  }

  public async listReplies(
    user: CommunicationUser,
    parentMessageId: string,
    input: { limit: number; cursor?: string }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const parent = await prisma.message.findFirst({
      where: { id: parentMessageId, organizationId, deletedAt: null },
      select: { channelId: true, conversationId: true, parentMessageId: true },
    });
    if (!parent || parent.parentMessageId) throw AppError.notFound("Message not found.");
    if (parent.channelId) await communicationAuth.assertChannelAccess(user, parent.channelId);
    else await communicationAuth.assertConversationMember(user, parent.conversationId!);
    const cursor = input.cursor ? await prisma.message.findFirst({
      where: { id: input.cursor, parentMessageId, organizationId },
      select: { createdAt: true, id: true },
    }) : null;
    if (input.cursor && !cursor) throw AppError.notFound("Reply cursor not found.");
    const replies = await prisma.message.findMany({
      where: {
        organizationId,
        parentMessageId,
        deletedAt: null,
        ...(cursor ? { OR: [{ createdAt: { gt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { gt: cursor.id } }] } : {}),
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: input.limit,
      include: communicationMessageInclude,
    });
    return { data: replies.map((reply) => this.toCommunicationMessage(reply)), nextCursor: replies.length === input.limit ? replies[replies.length - 1].id : null };
  }

  public async addCommunicationReaction(user: CommunicationUser, messageId: string, emoji: string) {
    const message = await this.assertMessageAccess(user, messageId);
    const reaction = await prisma.messageReaction.upsert({
      where: { messageId_userId_emoji: { messageId, userId: user.userId, emoji } },
      create: { organizationId: message.organizationId, messageId, userId: user.userId, emoji },
      update: {},
      select: { emoji: true },
    });
    return { messageId, emoji: reaction.emoji, userId: user.userId, action: "added" as const };
  }

  public async removeCommunicationReaction(user: CommunicationUser, messageId: string, emoji: string) {
    await this.assertMessageAccess(user, messageId);
    await prisma.messageReaction.deleteMany({ where: { messageId, userId: user.userId, emoji, organizationId: user.organizationId! } });
    return { messageId, emoji, userId: user.userId, action: "removed" as const };
  }

  private async assertMessageAccess(user: CommunicationUser, messageId: string) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const message = await prisma.message.findFirst({
      where: { id: messageId, organizationId, deletedAt: null },
      select: communicationMessageResourceSelect,
    });
    if (!message) throw AppError.notFound("Message not found.");
    if (message.channelId) await communicationAuth.assertChannelAccess(user, message.channelId);
    else if (message.conversationId) await communicationAuth.assertConversationMember(user, message.conversationId);
    else throw AppError.notFound("Message not found.");
    return message;
  }

  private async assertFileUploadAccess(
    user: CommunicationUser,
    file: { id: string; uploadedById: string; projectId: string | null }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    if (file.uploadedById === user.userId) {
      return;
    }
    if (!file.projectId) {
      throw AppError.notFound("File upload not found.");
    }
    try {
      await ProjectContainerService.validateProjectAccess(
        organizationId,
        file.projectId,
        user.userId,
        user.role,
        ProjectMemberRole.VIEWER
      );
    } catch (error) {
      if (error instanceof AppError) {
        throw AppError.notFound("File upload not found.");
      }
      throw error;
    }
    return;
  }

  private async resolveMessageLinkTarget(
    user: CommunicationUser,
    targetType: MessageLinkTargetType,
    targetId: string
  ): Promise<{ id: string; title: string }> {
    const organizationId = await communicationAuth.assertOrganization(user);
    try {
      switch (targetType) {
        case MessageLinkTargetType.TASK: {
          const task = await prisma.task.findFirst({
            where: { id: targetId, organizationId },
            select: { id: true, title: true, organizationId: true, projectId: true },
          });
          if (!task) throw AppError.notFound("Linked target not found.");
          const canView = await CentralizedPermissionService.canViewTask(
            {
              userId: user.userId,
              role: user.role ?? "",
              organizationId,
              tokenType: "access",
            },
            task
          );
          if (!canView) throw AppError.notFound("Linked target not found.");
          return { id: task.id, title: task.title };
        }
        case MessageLinkTargetType.LEAD: {
          const lead = await getLeadById(organizationId, user.userId, user.role ?? "", targetId);
          if (!lead) throw AppError.notFound("Linked target not found.");
          return { id: lead.id, title: lead.name };
        }
        case MessageLinkTargetType.DEAL: {
          const deal = await prisma.deal.findFirst({ where: { id: targetId, organizationId }, select: { id: true, name: true } });
          if (!deal) throw AppError.notFound("Linked target not found.");
          return { id: deal.id, title: deal.name };
        }
        case MessageLinkTargetType.CONTACT: {
          const contact = await prisma.contact.findFirst({ where: { id: targetId, organizationId }, select: { id: true, name: true } });
          if (!contact) throw AppError.notFound("Linked target not found.");
          return { id: contact.id, title: contact.name };
        }
        case MessageLinkTargetType.COMPANY: {
          const company = await prisma.company.findFirst({ where: { id: targetId, organizationId }, select: { id: true, name: true } });
          if (!company) throw AppError.notFound("Linked target not found.");
          return { id: company.id, title: company.name };
        }
        case MessageLinkTargetType.MEETING: {
          const meeting = await prisma.meeting.findFirst({ where: { id: targetId, organizationId }, select: { id: true, title: true } });
          if (!meeting) throw AppError.notFound("Linked target not found.");
          return { id: meeting.id, title: meeting.title };
        }
        case MessageLinkTargetType.PROJECT: {
          const project = await ProjectContainerService.validateProjectAccess(
            organizationId, targetId, user.userId, user.role, ProjectMemberRole.VIEWER
          );
          return { id: project.id, title: project.name };
        }
        case MessageLinkTargetType.DOCUMENT: {
          const file = await prisma.fileUpload.findFirst({
            where: { id: targetId, organizationId },
            select: { id: true, fileName: true, uploadedById: true, projectId: true },
          });
          if (!file) throw AppError.notFound("Linked target not found.");
          if (file.uploadedById !== user.userId && file.projectId) {
            await ProjectContainerService.validateProjectAccess(
              organizationId, file.projectId, user.userId, user.role, ProjectMemberRole.VIEWER
            );
          } else if (file.uploadedById !== user.userId) {
            throw AppError.notFound("Linked target not found.");
          }
          return { id: file.id, title: file.fileName };
        }
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw AppError.notFound("Linked target not found.");
      }
      throw error;
    }
  }

  public async createMessageLink(
    user: CommunicationUser,
    messageId: string,
    input: { targetType: MessageLinkTargetType; targetId: string }
  ) {
    const message = await this.assertMessageAccess(user, messageId);
    if (message.channelId) {
      await communicationAuth.assertChannelAccess(user, message.channelId, { requireWritable: true });
    }
    await this.resolveMessageLinkTarget(user, input.targetType, input.targetId);
    const existing = await prisma.messageLink.findUnique({
      where: { messageId_targetType_targetId: { messageId, targetType: input.targetType, targetId: input.targetId } },
      select: { id: true },
    });
    if (!existing) {
      const linkCount = await prisma.messageLink.count({
        where: { organizationId: message.organizationId, messageId },
      });
      if (linkCount >= 20) {
        throw AppError.conflict("A message may have at most 20 links.");
      }
    }
    return prisma.messageLink.upsert({
      where: { messageId_targetType_targetId: { messageId, targetType: input.targetType, targetId: input.targetId } },
      create: {
        organizationId: message.organizationId,
        messageId,
        targetType: input.targetType,
        targetId: input.targetId,
        createdById: user.userId,
      },
      update: {},
      select: { id: true, messageId: true, targetType: true, targetId: true, createdById: true, createdAt: true },
    });
  }

  public async listMessageLinks(user: CommunicationUser, messageId: string) {
    await this.assertMessageAccess(user, messageId);
    const links = await prisma.messageLink.findMany({
      where: { organizationId: user.organizationId!, messageId },
      orderBy: { createdAt: "asc" },
      select: { id: true, messageId: true, targetType: true, targetId: true, createdById: true, createdAt: true },
    });
    const visible = [];
    for (const link of links) {
      try {
        const target = await this.resolveMessageLinkTarget(user, link.targetType, link.targetId);
        visible.push({ ...link, target });
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode !== 404) throw error;
      }
    }
    return visible;
  }

  public async deleteMessageLink(user: CommunicationUser, messageId: string, linkId: string) {
    const message = await this.assertMessageAccess(user, messageId);
    const link = await prisma.messageLink.findFirst({
      where: { id: linkId, messageId, organizationId: message.organizationId },
      select: { id: true, createdById: true },
    });
    if (!link) throw AppError.notFound("Message link not found.");
    if (link.createdById !== user.userId) {
      if (!message.channelId) throw AppError.forbidden("You do not have permission to delete this link.");
      await communicationAuth.assertChannelAdmin(user, message.channelId);
    }
    await prisma.messageLink.delete({ where: { id: link.id } });
    return { id: link.id, deleted: true };
  }

  public async listTargetMessageLinks(
    user: CommunicationUser,
    input: { targetType?: MessageLinkTargetType; targetId?: string; limit: number; cursor?: string }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const cursor = input.cursor
      ? await prisma.messageLink.findFirst({
        where: { id: input.cursor, organizationId },
        select: { id: true, createdAt: true },
      })
      : null;
    if (input.cursor && !cursor) throw AppError.notFound("Link cursor not found.");
    const links = await prisma.messageLink.findMany({
      where: {
        organizationId,
        ...(input.targetType ? { targetType: input.targetType, targetId: input.targetId } : {}),
        message: {
          deletedAt: null,
          OR: [
            { channel: { organizationId, archivedAt: null, visibility: "PUBLIC" } },
            { channel: { organizationId, archivedAt: null, members: { some: { organizationId, userId: user.userId } } } },
            { conversation: { organizationId, members: { some: { organizationId, userId: user.userId } } } },
          ],
        },
        ...(cursor
          ? { AND: [{ OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }] }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit,
      select: {
        id: true, messageId: true, targetType: true, targetId: true, createdById: true, createdAt: true,
        message: { select: { channelId: true, conversationId: true, content: true, createdAt: true } },
      },
    });
    const visible = [];
    for (const link of links) {
      try {
        const target = await this.resolveMessageLinkTarget(user, link.targetType, link.targetId);
        visible.push({ ...link, target });
      } catch (error) {
        if (!(error instanceof AppError) || error.statusCode !== 404) throw error;
      }
    }
    return { data: visible, nextCursor: links.length === input.limit ? links[links.length - 1].id : null };
  }
  public async markRead(
    user: CommunicationUser,
    resource: { channelId?: string; conversationId?: string },
    lastReadMessageId: string
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    if (Boolean(resource.channelId) === Boolean(resource.conversationId)) {
      throw AppError.badRequest("Exactly one channelId or conversationId is required.");
    }
    if (resource.channelId) await communicationAuth.assertChannelAccess(user, resource.channelId);
    else await communicationAuth.assertConversationMember(user, resource.conversationId!);

    const message = await prisma.message.findFirst({
      where: {
        id: lastReadMessageId,
        organizationId,
        deletedAt: null,
        ...(resource.channelId ? { channelId: resource.channelId } : { conversationId: resource.conversationId }),
      },
      select: { id: true, createdAt: true },
    });
    if (!message) throw AppError.notFound("Message not found.");

    const key = resource.channelId
      ? { userId_channelId: { userId: user.userId, channelId: resource.channelId } }
      : { userId_conversationId: { userId: user.userId, conversationId: resource.conversationId } };
    const existing = await prisma.messageReadState.findUnique({ where: key as never });
    if (existing?.lastReadMessageId) {
      const existingMessage = await prisma.message.findUnique({
        where: { id: existing.lastReadMessageId },
        select: { createdAt: true, id: true },
      });
      if (
        existingMessage &&
        (existingMessage.createdAt > message.createdAt ||
          (existingMessage.createdAt.getTime() === message.createdAt.getTime() && existingMessage.id > message.id))
      ) {
        return existing;
      }
    }

    return prisma.messageReadState.upsert({
      where: key as never,
      create: {
        organizationId,
        userId: user.userId,
        channelId: resource.channelId,
        conversationId: resource.conversationId,
        lastReadMessageId: message.id,
      },
      update: { lastReadMessageId: message.id, lastReadAt: new Date() },
    });
  }

  public async getUnreadCounts(user: CommunicationUser) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const [channels, conversations, channelUnreadRows, conversationUnreadRows] = await Promise.all([
      prisma.channel.findMany({
        where: {
          organizationId,
          archivedAt: null,
          OR: [{ visibility: "PUBLIC" }, { members: { some: { organizationId, userId: user.userId } } }],
        },
        select: { id: true },
      }),
      prisma.conversation.findMany({
        where: { organizationId, members: { some: { organizationId, userId: user.userId } } },
        select: { id: true },
      }),
      prisma.$queryRaw<Array<{ resourceId: string; unreadCount: bigint }>>(Prisma.sql`
        SELECT m."channelId" AS "resourceId", COUNT(*)::bigint AS "unreadCount"
        FROM "Message" m
        JOIN "Channel" c ON c."id" = m."channelId"
        LEFT JOIN "MessageReadState" rs
          ON rs."organizationId" = m."organizationId"
         AND rs."userId" = ${user.userId}
         AND rs."channelId" = m."channelId"
        LEFT JOIN "Message" cursor_message ON cursor_message."id" = rs."lastReadMessageId"
        WHERE m."organizationId" = ${organizationId}
          AND m."deletedAt" IS NULL
          AND m."senderId" <> ${user.userId}
          AND c."archivedAt" IS NULL
          AND (c."visibility" = 'PUBLIC' OR EXISTS (
            SELECT 1 FROM "ChannelMember" cm
            WHERE cm."channelId" = c."id"
              AND cm."organizationId" = ${organizationId}
              AND cm."userId" = ${user.userId}
          ))
          AND (
            rs."lastReadMessageId" IS NULL
            OR m."createdAt" > cursor_message."createdAt"
            OR (m."createdAt" = cursor_message."createdAt" AND m."id" > cursor_message."id")
          )
        GROUP BY m."channelId"
      `),
      prisma.$queryRaw<Array<{ resourceId: string; unreadCount: bigint }>>(Prisma.sql`
        SELECT m."conversationId" AS "resourceId", COUNT(*)::bigint AS "unreadCount"
        FROM "Message" m
        JOIN "Conversation" c ON c."id" = m."conversationId"
        JOIN "ConversationMember" cm_access
          ON cm_access."conversationId" = c."id"
         AND cm_access."organizationId" = ${organizationId}
         AND cm_access."userId" = ${user.userId}
        LEFT JOIN "MessageReadState" rs
          ON rs."organizationId" = m."organizationId"
         AND rs."userId" = ${user.userId}
         AND rs."conversationId" = m."conversationId"
        LEFT JOIN "Message" cursor_message ON cursor_message."id" = rs."lastReadMessageId"
        WHERE m."organizationId" = ${organizationId}
          AND m."deletedAt" IS NULL
          AND m."senderId" <> ${user.userId}
          AND (
            rs."lastReadMessageId" IS NULL
            OR m."createdAt" > cursor_message."createdAt"
            OR (m."createdAt" = cursor_message."createdAt" AND m."id" > cursor_message."id")
          )
        GROUP BY m."conversationId"
      `),
    ]);

    const channelUnread = new Map(channelUnreadRows.map((row) => [row.resourceId, Number(row.unreadCount)]));
    const conversationUnread = new Map(conversationUnreadRows.map((row) => [row.resourceId, Number(row.unreadCount)]));
    const channelCounts = channels.map((channel) => ({ channelId: channel.id, unreadCount: channelUnread.get(channel.id) ?? 0 }));
    const conversationCounts = conversations.map((conversation) => ({ conversationId: conversation.id, unreadCount: conversationUnread.get(conversation.id) ?? 0 }));
    return { channels: channelCounts, conversations: conversationCounts };
  }

  public async pinMessage(user: CommunicationUser, messageId: string) {
    const message = await this.assertMessageAccess(user, messageId);
    if (message.channelId) await communicationAuth.assertChannelAdmin(user, message.channelId);
    else await communicationAuth.assertConversationMember(user, message.conversationId!);
    return prisma.pinnedMessage.upsert({
      where: { messageId },
      create: { organizationId: message.organizationId, messageId, channelId: message.channelId, conversationId: message.conversationId, pinnedById: user.userId },
      update: {},
      include: { message: { include: communicationMessageInclude }, pinnedBy: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    });
  }

  public async unpinMessage(user: CommunicationUser, messageId: string) {
    const message = await this.assertMessageAccess(user, messageId);
    if (message.channelId) await communicationAuth.assertChannelAdmin(user, message.channelId);
    else await communicationAuth.assertConversationMember(user, message.conversationId!);
    await prisma.pinnedMessage.deleteMany({ where: { messageId, organizationId: user.organizationId! } });
    return { messageId, action: "unpinned" as const };
  }

  public async listPins(user: CommunicationUser, resource: { channelId?: string; conversationId?: string }) {
    if (resource.channelId) await communicationAuth.assertChannelAccess(user, resource.channelId);
    else await communicationAuth.assertConversationMember(user, resource.conversationId!);
    const pins = await prisma.pinnedMessage.findMany({
      where: { organizationId: user.organizationId!, ...(resource.channelId ? { channelId: resource.channelId } : { conversationId: resource.conversationId }) },
      orderBy: { createdAt: "desc" },
      include: { message: { include: communicationMessageInclude }, pinnedBy: { select: { id: true, name: true, email: true, avatarUrl: true } } },
    });
    return pins.filter((pin) => !pin.message.deletedAt).map((pin) => ({ ...pin, message: this.toCommunicationMessage(pin.message) }));
  }

  public async saveMessage(user: CommunicationUser, messageId: string) {
    const message = await this.assertMessageAccess(user, messageId);
    return prisma.savedMessage.upsert({
      where: { messageId_userId: { messageId, userId: user.userId } },
      create: { organizationId: message.organizationId, messageId, userId: user.userId },
      update: {},
      include: { message: { include: communicationMessageInclude } },
    });
  }

  public async unsaveMessage(user: CommunicationUser, messageId: string) {
    await this.assertMessageAccess(user, messageId);
    await prisma.savedMessage.deleteMany({ where: { messageId, userId: user.userId, organizationId: user.organizationId! } });
    return { messageId, action: "unsaved" as const };
  }

  public async listSavedMessages(user: CommunicationUser, input: { limit: number; cursor?: string }) {
    const organizationId = await communicationAuth.assertOrganization(user);
    let cursorFilter: Prisma.SavedMessageWhereInput = {};
    if (input.cursor) {
      const cursor = await prisma.savedMessage.findFirst({ where: { id: input.cursor, organizationId, userId: user.userId }, select: { createdAt: true, id: true } });
      if (!cursor) throw AppError.notFound("Saved message cursor not found.");
      cursorFilter = { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] };
    }
    const rows = await prisma.savedMessage.findMany({
      where: {
        organizationId,
        userId: user.userId,
        ...cursorFilter,
        message: {
          deletedAt: null,
          OR: [
            { channel: { organizationId, visibility: "PUBLIC", archivedAt: null } },
            { channel: { organizationId, members: { some: { organizationId, userId: user.userId } } } },
            { conversation: { organizationId, members: { some: { organizationId, userId: user.userId } } } },
          ],
        },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: input.limit,
      include: { message: { include: communicationMessageInclude } },
    });
    return { data: rows.map((row) => ({ ...row, message: this.toCommunicationMessage(row.message) })), nextCursor: rows.length === input.limit ? rows[rows.length - 1].id : null };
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
      const organizationId = await communicationAuth.assertOrganization(first);
      const message = await prisma.message.findFirst({
        where: { id: messageId, organizationId },
        select: communicationMessageResourceSelect,
      });
      if (!message) {
        throw AppError.notFound("Message not found.");
      }
      await communicationAuth.assertCanModifyMessage(first, message, "delete");
      const deleted = await prisma.message.update({
        where: { id: message.id },
        data: { deletedAt: new Date(), deletedById: first.userId },
        include: communicationMessageInclude,
      });
      await AuditEventService.record({
        organizationId,
        actorId: first.userId,
        action: "COMMUNICATION_MESSAGE_DELETED",
        entityType: "MESSAGE",
        entityId: message.id,
      });
      return deleted;
    }
    return this.deleteLegacyMessage(first as {
      organizationId: string;
      userId: string;
      messageId: string;
      userRole?: string;
    });
  }

  /**
   * Validates access to a channel for a user within an organization.
   * If the channel exists in PostgreSQL:
   * - Ensures tenant isolation (rejects cross-organization access with CROSS_TENANT_FORBIDDEN).
   * - Enforces private channel membership (rejects non-members with FORBIDDEN).
   * - Checks archived status if requireWritable is requested.
   */
  public async assertChannelAccess(
    organizationId: string,
    userId: string,
    channelNameOrId: string,
    options: { requireWritable?: boolean } = {}
  ): Promise<void> {
    const normalized = channelNameOrId.trim().toLowerCase();
    const dbChannel = prisma.channel
      ? await prisma.channel.findFirst({
        where: {
          OR: [
            { id: channelNameOrId.trim() },
            { name: { equals: normalized, mode: "insensitive" } },
            { slug: { equals: normalized, mode: "insensitive" } },
          ],
          organizationId,
        },
        select: {
          id: true,
          organizationId: true,
          visibility: true,
          archivedAt: true,
        },
      })
      : null;

    if (dbChannel) {
      if (dbChannel.organizationId !== organizationId) {
        throw new AppError(
          ErrorCode.CROSS_TENANT_FORBIDDEN,
          "Channel belongs to a different organization",
          403
        );
      }

      if (dbChannel.visibility === "PRIVATE") {
        const isMember = prisma.channelMember
          ? await prisma.channelMember.findFirst({
            where: {
              channelId: dbChannel.id,
              organizationId,
              userId,
            },
          })
          : null;
        if (!isMember) {
          throw new AppError(
            ErrorCode.FORBIDDEN,
            "Private channel access requires channel membership",
            403
          );
        }
      }

      if (options.requireWritable && dbChannel.archivedAt) {
        throw new AppError(ErrorCode.FORBIDDEN, "Channel is archived", 403);
      }
    }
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
      await this.assertChannelAccess(params.organizationId, params.senderId, normalizedChannel, { requireWritable: true });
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
    } else if (parent.type === "CHANNEL" && parent.channel) {
      await this.assertChannelAccess(params.organizationId, params.senderId, parent.channel, { requireWritable: true });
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
    } else if (parent.type === "CHANNEL" && parent.channel) {
      await this.assertChannelAccess(organizationId, userId, parent.channel);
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
    } else if (message.type === "CHANNEL" && message.channel) {
      await this.assertChannelAccess(params.organizationId, params.senderId, message.channel);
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
    } else if (message.type === "CHANNEL" && message.channel) {
      await this.assertChannelAccess(params.organizationId, params.userId, message.channel);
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
      await this.assertChannelAccess(organizationId, userId, normalizedChannel);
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
      await this.assertChannelAccess(params.organizationId, params.userId, normalizedChannel);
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
    await this.assertChannelAccess(organizationId, userId, normalizedChannel);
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

    if (message.receiverId) {
      const isParticipant =
        message.senderId === params.userId || message.receiverId === params.userId;
      if (!isParticipant) {
        throw new AppError(ErrorCode.FORBIDDEN, "You are not a participant in this conversation", 403);
      }
    } else if (message.channel) {
      await this.assertChannelAccess(params.organizationId, params.userId, message.channel);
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

    if (message.receiverId) {
      const isParticipant =
        message.senderId === params.userId || message.receiverId === params.userId;
      if (!isParticipant) {
        throw new AppError(ErrorCode.FORBIDDEN, "You are not a participant in this conversation", 403);
      }
    } else if (message.channel) {
      await this.assertChannelAccess(params.organizationId, params.userId, message.channel);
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
