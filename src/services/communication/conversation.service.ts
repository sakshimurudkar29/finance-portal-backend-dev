import { ConversationType, Prisma } from "@prisma/client";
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
}

export const conversationService = new ConversationService();
