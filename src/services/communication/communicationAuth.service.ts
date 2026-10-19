import { CommunicationMemberRole } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AuthPayload } from "../../middleware/auth";
import { AppError } from "../../shared/error";

export type CommunicationUser = Pick<AuthPayload, "userId" | "organizationId"> & {
  role?: AuthPayload["role"];
};

export interface CommunicationMessageResource {
  organizationId: string;
  senderId: string;
  channelId: string | null;
  conversationId: string | null;
  deletedAt: Date | null;
}

class CommunicationAuthService {
  public async assertOrganization(user: CommunicationUser): Promise<string> {
    return this.organizationId(user);
  }

  private organizationId(user: CommunicationUser): string {
    if (!user.organizationId) {
      throw AppError.forbidden("This action requires an organization context.");
    }

    return user.organizationId;
  }

  public async assertChannelAccess(
    user: CommunicationUser,
    channelId: string,
    options: { requireWritable?: boolean } = {}
  ) {
    const organizationId = this.organizationId(user);
    const channel = await prisma.channel.findFirst({
      where: { id: channelId, organizationId },
    });

    if (!channel) {
      throw AppError.notFound("Channel not found");
    }

    if (channel.visibility === "PRIVATE") {
      const membership = await prisma.channelMember.findFirst({
        where: { channelId: channel.id, organizationId, userId: user.userId },
      });

      if (!membership) {
        throw AppError.notFound("Channel not found");
      }
    }

    if (options.requireWritable && channel.archivedAt) {
      throw AppError.forbidden("Channel is archived.");
    }

    if (options.requireWritable && channel.isReadOnly) {
      throw AppError.forbidden("Channel is read-only.");
    }

    return channel;
  }

  public async assertConversationMember(
    user: CommunicationUser,
    conversationId: string
  ) {
    const organizationId = this.organizationId(user);
    const conversation = await prisma.conversation.findFirst({
      where: { id: conversationId, organizationId },
    });

    if (!conversation) {
      throw AppError.notFound("Conversation not found");
    }

    const membership = await prisma.conversationMember.findFirst({
      where: { conversationId: conversation.id, organizationId, userId: user.userId },
    });

    if (!membership) {
      throw AppError.notFound("Conversation not found");
    }

    return conversation;
  }

  public async assertConversationAdmin(
    user: CommunicationUser,
    conversationId: string
  ) {
    const conversation = await this.assertConversationMember(user, conversationId);
    const membership = await prisma.conversationMember.findFirst({
      where: {
        conversationId: conversation.id,
        organizationId: conversation.organizationId,
        userId: user.userId,
        role: { in: [CommunicationMemberRole.OWNER, CommunicationMemberRole.ADMIN] },
      },
    });

    if (!membership) {
      throw AppError.forbidden("You do not have conversation administration permission.");
    }

    return conversation;
  }

  public async assertCanModifyMessage(
    user: CommunicationUser,
    message: CommunicationMessageResource,
    action: "edit" | "delete"
  ): Promise<void> {
    const organizationId = this.organizationId(user);

    if (message.organizationId !== organizationId) {
      throw AppError.notFound("Message not found");
    }

    if (message.deletedAt) {
      throw AppError.notFound("Message not found");
    }

    if (message.senderId === user.userId) {
      if (message.channelId) {
        await this.assertChannelAccess(user, message.channelId);
      } else if (message.conversationId) {
        await this.assertConversationMember(user, message.conversationId);
      } else {
        throw AppError.notFound("Message not found");
      }

      return;
    }

    if (action === "delete" && message.channelId) {
      await this.assertChannelAdmin(user, message.channelId);
      return;
    }

    throw AppError.forbidden("You do not have permission to modify this message.");
  }

  public async assertChannelAdmin(
    user: CommunicationUser,
    channelId: string
  ) {
    const organizationId = this.organizationId(user);

    // Assert access first so private channels return 404 for non-members without revealing their existence.
    const channel = await this.assertChannelAccess(user, channelId);

    const membership = await prisma.channelMember.findFirst({
      where: {
        channelId: channel.id,
        organizationId,
        userId: user.userId,
        role: { in: [CommunicationMemberRole.OWNER, CommunicationMemberRole.ADMIN] },
      },
    });

    if (!membership) {
      throw AppError.forbidden("You do not have channel administration permission.");
    }

    return channel;
  }
}

export const communicationAuth = new CommunicationAuthService();