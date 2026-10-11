import {
  CommunicationChannelVisibility,
  CommunicationMemberRole,
  Prisma,
} from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { CommunicationUser, communicationAuth } from "./communicationAuth.service";
import { AuditEventService } from "../auditEvent.service";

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
      audience?: "INTERNAL" | "CLIENT_SHARED";
      clientId?: string | null;
    }
  ) {
    const organizationId = await communicationAuth.assertOrganization(user);
    const audience = input.audience ?? "INTERNAL";
    const clientId = input.clientId ?? null;
    if (audience === "CLIENT_SHARED" && user.role !== "ADMIN" && user.role !== "SUPER_ADMIN") {
      throw AppError.forbidden("Only organization administrators can create client-shared channels.");
    }
    if (audience === "CLIENT_SHARED" && !clientId) {
      throw AppError.badRequest("clientId is required for client-shared channels.");
    }
    if (audience === "INTERNAL" && clientId) {
      throw AppError.badRequest("Internal channels cannot have a clientId.");
    }

    return prisma.$transaction(async (tx) => {
      if (clientId) {
        const client = await tx.client.findFirst({
          where: { id: clientId, organizationId },
          select: { id: true },
        });
        if (!client) {
          throw AppError.badRequest("Client does not belong to this organization.");
        }
      }
      const slug = await uniqueSlug(tx, organizationId, input.name);
      const channel = await tx.channel.create({
        data: {
          organizationId,
          name: input.name,
          slug,
          description: input.description ?? null,
          visibility: input.visibility as CommunicationChannelVisibility,
          audience,
          clientId,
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
      audience?: "INTERNAL" | "CLIENT_SHARED";
      clientId?: string | null;
      isReadOnly?: boolean;
    }
  ) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);

    const audience = input.audience ?? channel.audience;

    // Reject an explicitly supplied clientId when the effective audience is INTERNAL.
    if (
      audience === "INTERNAL" &&
      input.clientId !== undefined &&
      input.clientId !== null
    ) {
      throw AppError.badRequest(
        "Internal channels cannot have a clientId."
      );
    }

    const clientId =
      audience === "INTERNAL"
        ? null
        : input.clientId !== undefined
          ? input.clientId
          : channel.clientId;

    const actorMembership = await prisma.channelMember.findFirst({
      where: {
        channelId: channel.id,
        organizationId: channel.organizationId,
        userId: user.userId,
      },
      select: { role: true },
    });

    if (
      audience === "CLIENT_SHARED" &&
      actorMembership?.role !== CommunicationMemberRole.OWNER &&
      actorMembership?.role !== CommunicationMemberRole.ADMIN
    ) {
      throw AppError.forbidden(
        "Only channel owners and admins can enable client sharing."
      );
    }

    if (audience === "CLIENT_SHARED" && !clientId) {
      throw AppError.badRequest(
        "clientId is required for client-shared channels."
      );
    }

    if (clientId) {
      const client = await prisma.client.findFirst({
        where: {
          id: clientId,
          organizationId: channel.organizationId,
        },
        select: { id: true },
      });

      if (!client) {
        throw AppError.badRequest(
          "Client does not belong to this organization."
        );
      }
    }

    const data: Prisma.ChannelUpdateInput = {};

    if (input.name !== undefined) data.name = input.name;
    if (input.description !== undefined) {
      data.description = input.description;
    }
    if (input.visibility !== undefined) {
      data.visibility =
        input.visibility as CommunicationChannelVisibility;
    }
    if (input.isReadOnly !== undefined) {
      data.isReadOnly = input.isReadOnly;
    }

    // Persist the effective audience, not just an explicitly supplied value.
    data.audience = audience;

    // Keep the client relation consistent with the effective audience.
    if (audience === "INTERNAL") {
      data.client = { disconnect: true };
    } else if (clientId) {
      data.client = { connect: { id: clientId } };
    }

    if (input.name && input.name !== channel.name) {
      data.slug = await uniqueSlug(
        prisma,
        channel.organizationId,
        input.name
      );
    }

    const updated = await prisma.channel.update({
      where: { id: channel.id },
      data,
      include: channelInclude,
    });

    await AuditEventService.record({
      organizationId: channel.organizationId,
      actorId: user.userId,
      action: "COMMUNICATION_CHANNEL_UPDATED",
      entityType: "CHANNEL",
      entityId: channel.id,
      metadata: { fields: Object.keys(input) },
    });

    return updated;
  }


  async archiveChannel(user: CommunicationUser, channelId: string) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    const archived = await prisma.channel.update({
      where: { id: channel.id },
      data: { archivedAt: new Date(), archivedById: user.userId },
      include: channelInclude,
    });
    await AuditEventService.record({
      organizationId: channel.organizationId,
      actorId: user.userId,
      action: "COMMUNICATION_CHANNEL_ARCHIVED",
      entityType: "CHANNEL",
      entityId: channel.id,
    });
    return archived;
  }

  async restoreChannel(user: CommunicationUser, channelId: string) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    const restored = await prisma.channel.update({
      where: { id: channel.id },
      data: { archivedAt: null, archivedById: null },
      include: channelInclude,
    });
    await AuditEventService.record({
      organizationId: channel.organizationId,
      actorId: user.userId,
      action: "COMMUNICATION_CHANNEL_RESTORED",
      entityType: "CHANNEL",
      entityId: channel.id,
    });
    return restored;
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
    if (input.role === "OWNER" || input.role === "ADMIN") {
      const actor = await prisma.channelMember.findFirst({
        where: {
          channelId: channel.id,
          organizationId: channel.organizationId,
          userId: user.userId,
        },
        select: { role: true },
      });

      if (!actor || actor.role !== CommunicationMemberRole.OWNER) {
        throw AppError.forbidden(
          "Only a channel owner can grant privileged roles."
        );
      }
    }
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
    role: "OWNER" | "ADMIN" | "MEMBER" | undefined
  ) {
    const channel = await communicationAuth.assertChannelAdmin(user, channelId);
    const member = await prisma.channelMember.findFirst({
      where: { channelId: channel.id, organizationId: channel.organizationId, userId: memberUserId },
    });
    if (!member) {
      throw AppError.notFound("Channel member not found.");
    }
    const actor = await prisma.channelMember.findFirst({
      where: { channelId: channel.id, organizationId: channel.organizationId, userId: user.userId },
      select: { role: true },
    });
    if (!actor) throw AppError.forbidden("You do not have channel administration permission.");
    const targetIsPrivileged = member.role === CommunicationMemberRole.OWNER || member.role === CommunicationMemberRole.ADMIN;
    if (targetIsPrivileged && actor.role !== CommunicationMemberRole.OWNER) {
      throw AppError.forbidden("Only an owner can modify an owner or admin.");
    }
    if (
      (role === CommunicationMemberRole.OWNER ||
        role === CommunicationMemberRole.ADMIN) &&
      actor.role !== CommunicationMemberRole.OWNER
    ) {
      throw AppError.forbidden(
        "Only a channel owner can grant privileged roles."
      );
    }

    if (member.role === CommunicationMemberRole.OWNER && role !== "OWNER") {
      await this.assertNotLastOwner(channel.id, channel.organizationId);
    }
    const nextRole = role ?? member.role;

    const updated = await prisma.channelMember.update({
      where: { id: member.id },
      data: {
        role: nextRole as CommunicationMemberRole,
      },
      include: {
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    });
    await AuditEventService.record({
      organizationId: channel.organizationId,
      actorId: user.userId,
      action: "COMMUNICATION_MEMBER_UPDATED",
      entityType: "CHANNEL_MEMBER",
      entityId: member.id,
      metadata: { memberUserId, role: nextRole },
    });
    return updated;
  }

  async removeMember(user: CommunicationUser, channelId: string, memberUserId: string) {
    const channel = await communicationAuth.assertChannelAccess(user, channelId);
    const member = await prisma.channelMember.findFirst({
      where: { channelId: channel.id, organizationId: channel.organizationId, userId: memberUserId },
    });
    if (!member) {
      throw AppError.notFound("Channel member not found.");
    }
    if (memberUserId !== user.userId) {
      await communicationAuth.assertChannelAdmin(user, channelId);
      const actor = await prisma.channelMember.findFirst({
        where: { channelId: channel.id, organizationId: channel.organizationId, userId: user.userId },
        select: { role: true },
      });
      if (!actor) {
        throw AppError.forbidden("You do not have channel administration permission.");
      }
      const targetIsPrivileged = member.role === CommunicationMemberRole.OWNER || member.role === CommunicationMemberRole.ADMIN;
      if (targetIsPrivileged && actor.role !== CommunicationMemberRole.OWNER) {
        throw AppError.forbidden("Only an owner can remove an owner or admin.");
      }
    }
    if (member.role === CommunicationMemberRole.OWNER) {
      await this.assertNotLastOwner(channel.id, channel.organizationId);
    }

    await prisma.channelMember.delete({ where: { id: member.id } });

    await AuditEventService.record({
      organizationId: channel.organizationId,
      actorId: user.userId,
      action: "COMMUNICATION_MEMBER_REMOVED",
      entityType: "CHANNEL_MEMBER",
      entityId: member.id,
      metadata: {
        memberUserId,
        role: member.role,
      },
    });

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
