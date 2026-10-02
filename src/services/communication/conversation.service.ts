import { CommunicationMemberRole, ConversationType, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { CommunicationUser, communicationAuth } from "./communicationAuth.service";

const conversationInclude = {
  members: {
    include: {
      user: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
  },
  createdBy: { select: { id: true, name: true, email: true, avatarUrl: true } },
  messages: {
    where: { deletedAt: null },
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
    include: {
      sender: { select: { id: true, name: true, avatarUrl: true } },
    },
  },
} satisfies Prisma.ConversationInclude;

export class ConversationService {
  async createOrGetDirectConversation(user: CommunicationUser, targetUserId: string) {
    const organizationId = await communicationAuth.assertOrganization(user);

    if (targetUserId === user.userId) {
      throw AppError.badRequest("You cannot create a direct conversation with yourself.");
    }

    const target = await prisma.user.findFirst({
      where: { id: targetUserId, organizationId, isActive: true, isSuspended: false },
      select: { id: true },
    });
    if (!target) {
      throw AppError.notFound("User not found in this organization.");
    }

    const directKey = [user.userId, targetUserId].sort().join(":");
    const existing = await prisma.conversation.findUnique({
      where: { organizationId_directKey: { organizationId, directKey } },
      include: conversationInclude,
    });
    if (existing) {
      return existing;
    }

    return prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.create({
        data: {
          organizationId,
          type: ConversationType.DIRECT,
          directKey,
          createdById: user.userId,
          members: {
            create: [
              { organizationId, userId: user.userId },
              { organizationId, userId: target.id },
            ],
          },
        },
      });

      return tx.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
        include: conversationInclude,
      });
    }).catch((error: unknown) => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return prisma.conversation.findUniqueOrThrow({
          where: { organizationId_directKey: { organizationId, directKey } },
          include: conversationInclude,
        });
      }
      throw error;
    });
  }

  async listConversations(user: CommunicationUser) {
    const organizationId = await communicationAuth.assertOrganization(user);
    return prisma.conversation.findMany({
      where: {
        organizationId,
        members: { some: { organizationId, userId: user.userId } },
      },
      include: conversationInclude,
      orderBy: { updatedAt: "desc" },
    });
  }

  async createGroupConversation(
    user: CommunicationUser,
    input: { name: string; memberIds: string[] }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const memberIds = [...new Set(input.memberIds)];
    if (memberIds.includes(user.userId)) {
      throw AppError.badRequest("The creator must not be included in memberIds.");
    }
    if (memberIds.length < 2) {
      throw AppError.badRequest("A group conversation requires at least two other members.");
    }

    const members = await prisma.user.findMany({
      where: {
        id: { in: memberIds },
        organizationId,
        isActive: true,
        isSuspended: false,
      },
      select: { id: true },
    });
    if (members.length !== memberIds.length) {
      throw AppError.notFound("All group members must belong to this organization.");
    }

    return prisma.$transaction(async (tx) => {
      const conversation = await tx.conversation.create({
        data: {
          organizationId,
          type: ConversationType.GROUP,
          name: input.name,
          createdById: user.userId,
          members: {
            create: [
              { organizationId, userId: user.userId, role: CommunicationMemberRole.OWNER },
              ...memberIds.map((userId) => ({ organizationId, userId })),
            ],
          },
        },
      });

      return tx.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
        include: conversationInclude,
      });
    });
  }

  async getConversation(user: CommunicationUser, conversationId: string) {
    await communicationAuth.assertConversationMember(user, conversationId);
    return prisma.conversation.findFirstOrThrow({
      where: { id: conversationId, organizationId: user.organizationId! },
      include: conversationInclude,
    });
  }

  async listMembers(user: CommunicationUser, conversationId: string) {
    const conversation = await communicationAuth.assertConversationMember(user, conversationId);
    return prisma.conversationMember.findMany({
      where: { conversationId: conversation.id, organizationId: conversation.organizationId },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async addMember(user: CommunicationUser, conversationId: string, targetUserId: string) {
    const conversation = await communicationAuth.assertConversationAdmin(user, conversationId);
    if (conversation.type === ConversationType.DIRECT) {
      throw AppError.badRequest("Direct conversations cannot have members added.");
    }

    const target = await prisma.user.findFirst({
      where: {
        id: targetUserId,
        organizationId: conversation.organizationId,
        isActive: true,
        isSuspended: false,
      },
      select: { id: true },
    });
    if (!target) {
      throw AppError.notFound("User not found in this organization.");
    }

    const existing = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId: targetUserId } },
    });
    if (existing) {
      throw AppError.conflict("User is already a member of this conversation.");
    }

    return prisma.conversationMember.create({
      data: { conversationId, organizationId: conversation.organizationId, userId: targetUserId },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });
  }

  async updateMember(
    user: CommunicationUser,
    conversationId: string,
    targetUserId: string,
    role: "OWNER" | "ADMIN" | "MEMBER"
  ) {
    const conversation = await communicationAuth.assertConversationAdmin(user, conversationId);
    if (conversation.type === ConversationType.DIRECT) {
      throw AppError.badRequest("Direct conversations cannot have members changed.");
    }

    const member = await prisma.conversationMember.findFirst({
      where: { conversationId, organizationId: conversation.organizationId, userId: targetUserId },
    });
    if (!member) {
      throw AppError.notFound("Conversation member not found.");
    }
    if (member.role === CommunicationMemberRole.OWNER && role !== "OWNER") {
      await this.assertNotLastOwner(conversation.id, conversation.organizationId);
    }

    return prisma.conversationMember.update({
      where: { id: member.id },
      data: { role: role as CommunicationMemberRole },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });
  }

  async removeMember(user: CommunicationUser, conversationId: string, targetUserId: string) {
    const conversation = await communicationAuth.assertConversationMember(user, conversationId);
    if (conversation.type === ConversationType.DIRECT) {
      throw AppError.badRequest("Direct conversations cannot have members removed.");
    }
    if (targetUserId !== user.userId) {
      await communicationAuth.assertConversationAdmin(user, conversationId);
    }

    const member = await prisma.conversationMember.findFirst({
      where: { conversationId, organizationId: conversation.organizationId, userId: targetUserId },
    });
    if (!member) {
      throw AppError.notFound("Conversation member not found.");
    }
    if (member.role === CommunicationMemberRole.OWNER) {
      await this.assertNotLastOwner(conversation.id, conversation.organizationId);
    }

    await prisma.conversationMember.delete({ where: { id: member.id } });
    return { success: true };
  }

  private async assertNotLastOwner(conversationId: string, organizationId: string) {
    const ownerCount = await prisma.conversationMember.count({
      where: { conversationId, organizationId, role: CommunicationMemberRole.OWNER },
    });
    if (ownerCount <= 1) {
      throw AppError.conflict("The last conversation owner cannot be removed or demoted.");
    }
  }
}

export const conversationService = new ConversationService();
