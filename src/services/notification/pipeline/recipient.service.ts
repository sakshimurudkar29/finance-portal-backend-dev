import { prisma } from "../../../lib/prisma";
import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";

export interface ResolvedRecipient {
  userId: string;
  email?: string;
  name?: string;
}

/**
 * Recipient Service:
 * Resolves candidate user IDs for the given event, strictly scoped to the event's organization.
 */
export async function resolveRecipients(
  event: NotificationEventEnvelope
): Promise<ResolvedRecipient[]> {
  const { organizationId, aggregateType, aggregateId, targetRecipients, payload } = event;
  const candidateUserIds = new Set<string>();

  // 1. Explicit user IDs from event target
  if (targetRecipients?.userIds && targetRecipients.userIds.length > 0) {
    for (const uid of targetRecipients.userIds) {
      if (uid) candidateUserIds.add(uid);
    }
  }

  // 2. Direct payload recipient if present (e.g., payload.recipientId or payload.assignedToId)
  if (payload?.recipientId && typeof payload.recipientId === "string") {
    candidateUserIds.add(payload.recipientId);
  }
  if (payload?.assignedToId && typeof payload.assignedToId === "string") {
    candidateUserIds.add(payload.assignedToId);
  }

  // 3. Entity lookup if no explicit recipients provided
  if (candidateUserIds.size === 0 && aggregateId) {
    try {
      if (aggregateType === "LEAD") {
        const lead = await prisma.lead.findFirst({
          where: { id: aggregateId, organizationId },
          select: { assignedToId: true },
        });
        if (lead?.assignedToId) candidateUserIds.add(lead.assignedToId);
      } else if (aggregateType === "TASK") {
        const task = await prisma.task.findFirst({
          where: { id: aggregateId, organizationId },
          select: { assignedToId: true },
        });
        if (task?.assignedToId) candidateUserIds.add(task.assignedToId);
      } else if (aggregateType === "DEAL") {
        const deal = await prisma.deal.findFirst({
          where: { id: aggregateId, organizationId },
          select: { assignedToId: true },
        });
        if (deal?.assignedToId) candidateUserIds.add(deal.assignedToId);
      }
    } catch {
      // Best-effort lookup fallback
    }
  }

  // 4. Role-based recipients (e.g. notify all workspace Admins)
  if (targetRecipients?.roles && targetRecipients.roles.length > 0) {
    const roleUsers = await prisma.user.findMany({
      where: {
        organizationId,
        role: {
          name: { in: targetRecipients.roles, mode: "insensitive" },
        },
      },
      select: { id: true },
    });
    for (const u of roleUsers) {
      candidateUserIds.add(u.id);
    }
  }

  // 5. Exclude explicit excludeUserIds
  if (targetRecipients?.excludeUserIds) {
    for (const exId of targetRecipients.excludeUserIds) {
      candidateUserIds.delete(exId);
    }
  }

  if (candidateUserIds.size === 0) {
    return [];
  }

  // 6. Strict Tenant Verification: Only return users verified to belong to this organization
  const verifiedUsers = await prisma.user.findMany({
    where: {
      id: { in: Array.from(candidateUserIds) },
      organizationId,
    },
    select: {
      id: true,
      email: true,
      name: true,
    },
  });

  return verifiedUsers.map((u) => ({
    userId: u.id,
    email: u.email,
    name: u.name ?? undefined,
  }));
}
