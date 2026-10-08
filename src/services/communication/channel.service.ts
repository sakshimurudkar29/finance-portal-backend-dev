import {
  CommunicationChannelVisibility,
  CommunicationMemberRole,
  Prisma,
} from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { CommunicationUser, communicationAuth } from "./communicationAuth.service";

const channelInclude = {
  createdBy: { select: { id: true, name: true, email: true, avatarUrl: true } },
  members: {
    include: {
      user: { select: { id: true, name: true, email: true, avatarUrl: true } },
    },
  },
} satisfies Prisma.ChannelInclude;

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "channel"
  );
}

async function uniqueSlug(
  db: Prisma.TransactionClient | typeof prisma,
  organizationId: string,
  name: string
): Promise<string> {
  const base = slugify(name);
  let slug = base;
  let suffix = 2;

  while (
    await db.channel.findFirst({
      where: { organizationId, slug },
      select: { id: true },
    })
  ) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }

  return slug;
}

export class ChannelService {
  async createChannel(
    user: CommunicationUser,
    input: {
      name: string;
      description?: string | null;
      visibility: "PUBLIC" | "PRIVATE";
    }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);

    return prisma.$transaction(async (tx) => {
      const slug = await uniqueSlug(tx, organizationId, input.name);
      const channel = await tx.channel.create({
        data: {
          organizationId,
          name: input.name,
          slug,
          description: input.description ?? null,
          visibility: input.visibility as CommunicationChannelVisibility,
          createdById: user.userId,
        },
      });

      await tx.channelMember.create({
        data: {
          organizationId,
          channelId: channel.id,
          userId: user.userId,
          role: CommunicationMemberRole.OWNER,
        },
      });

      return tx.channel.findUniqueOrThrow({
        where: { id: channel.id },
        include: channelInclude,
      });
    });
  }

  async listChannels(user: CommunicationUser, includeArchived: boolean) {
    const organizationId = await communicationAuth.assertOrganization(user);

    return prisma.channel.findMany({
      where: {
        organizationId,
        ...(includeArchived ? {} : { archivedAt: null }),
        OR: [
          { visibility: CommunicationChannelVisibility.PUBLIC },
          { members: { some: { userId: user.userId, organizationId } } },
        ],
      },
      include: channelInclude,
      orderBy: { name: "asc" },
    });
  }

  async getChannel(user: CommunicationUser, channelId: string) {
    const channel = await communicationAuth.assertChannelAccess(user, channelId);
    return prisma.channel.findUniqueOrThrow({
      where: { id: channel.id },
      include: channelInclude,
    });
  }

  async updateChannel(
    user: CommunicationUser,
    channelId: string,
    input: {
      name?: string;
      description?: string | null;
      visibility?: "PUBLIC" | "PRIVATE";
    }
  ) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    const data: Prisma.ChannelUpdateInput = { ...input };

    if (input.name && input.name !== channel.name) {
      data.slug = await uniqueSlug(prisma, channel.organizationId, input.name);
    }

    return prisma.channel.update({
      where: { id: channel.id },
      data,
      include: channelInclude,
    });
  }

  async archiveChannel(user: CommunicationUser, channelId: string) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    return prisma.channel.update({
      where: { id: channel.id },
      data: { archivedAt: new Date() },
      include: channelInclude,
    });
  }

  async listMembers(user: CommunicationUser, channelId: string) {
    const channel = await communicationAuth.assertChannelAccess(user, channelId);
    return prisma.channelMember.findMany({
      where: { channelId: channel.id, organizationId: channel.organizationId },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  async addMember(
    user: CommunicationUser,
    channelId: string,
    input: { userId: string; role: "OWNER" | "ADMIN" | "MEMBER" }
  ) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    const target = await prisma.user.findFirst({
      where: {
        id: input.userId,
        organizationId: channel.organizationId,
        isActive: true,
        isSuspended: false,
      },
    });

    if (!target) {
      throw AppError.notFound("User not found in this organization.");
    }

    const existing = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId: input.userId } },
    });
    if (existing) {
      throw AppError.conflict("User is already a member of this channel.");
    }

    return prisma.channelMember.create({
      data: {
        organizationId: channel.organizationId,
        channelId: channel.id,
        userId: input.userId,
        role: input.role as CommunicationMemberRole,
      },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });
  }

  async updateMember(
    user: CommunicationUser,
    channelId: string,
    memberUserId: string,
    role: "OWNER" | "ADMIN" | "MEMBER"
  ) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    const member = await prisma.channelMember.findFirst({
      where: { channelId: channel.id, organizationId: channel.organizationId, userId: memberUserId },
    });
    if (!member) {
      throw AppError.notFound("Channel member not found.");
    }

    if (member.role === CommunicationMemberRole.OWNER && role !== "OWNER") {
      await this.assertNotLastOwner(channel.id, channel.organizationId);
    }

    return prisma.channelMember.update({
      where: { id: member.id },
      data: { role: role as CommunicationMemberRole },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });
  }

  async removeMember(user: CommunicationUser, channelId: string, memberUserId: string) {
    const channel = await communicationAuth.assertChannelAccess(user, channelId);
    if (memberUserId !== user.userId) {
      await communicationAuth.assertChannelAdmin(user, channelId);
    }

    const member = await prisma.channelMember.findFirst({
      where: { channelId: channel.id, organizationId: channel.organizationId, userId: memberUserId },
    });
    if (!member) {
      throw AppError.notFound("Channel member not found.");
    }
    if (member.role === CommunicationMemberRole.OWNER) {
      await this.assertNotLastOwner(channel.id, channel.organizationId);
    }

    await prisma.channelMember.delete({ where: { id: member.id } });
    return { success: true };
  }

  private async assertNotLastOwner(channelId: string, organizationId: string) {
    const owners = await prisma.channelMember.count({
      where: { channelId, organizationId, role: CommunicationMemberRole.OWNER },
    });
    if (owners <= 1) {
      throw AppError.conflict("The last channel owner cannot be removed or demoted.");
    }
  }
}

export const channelService = new ChannelService();
