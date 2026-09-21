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
  const normEvent = (event.eventType || "").toUpperCase();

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
      } else if (aggregateType === "COMMUNICATION") {
        const normEvent = (event.eventType || "").toUpperCase();
        if (normEvent === "COMMUNICATION.WHATSAPP_RECEIVED") {
          // Check WhatsAppMessage -> conversation.assignedToId or direct conversation
          const msg = await (prisma as any).whatsAppMessage.findUnique({
            where: { id: aggregateId },
            include: { conversation: { select: { assignedToId: true, organizationId: true } } },
          });
          if (msg?.conversation?.organizationId === organizationId && msg.conversation.assignedToId) {
            candidateUserIds.add(msg.conversation.assignedToId);
          } else if (!msg) {
            const conv = await (prisma as any).whatsAppConversation.findFirst({
              where: { id: aggregateId, organizationId },
              select: { assignedToId: true },
            });
            if (conv?.assignedToId) candidateUserIds.add(conv.assignedToId);
          }
          // Fallback: organization ADMINs
          if (candidateUserIds.size === 0) {
            const admins = await prisma.user.findMany({
              where: {
                organizationId,
                role: { name: { in: ["ADMIN"], mode: "insensitive" } },
              },
              select: { id: true },
            });
            for (const a of admins) candidateUserIds.add(a.id);
          }
        } else if (normEvent === "COMMUNICATION.EMAIL_RECEIVED") {
          const email = await (prisma as any).email.findFirst({
            where: { id: aggregateId, organizationId },
            select: { to: true, sentById: true },
          });
          const recipientEmail = email?.to || payload?.recipientEmail;
          if (recipientEmail) {
            const emailAccount = await (prisma as any).emailAccount.findFirst({
              where: { organizationId, emailAddress: recipientEmail },
              select: { userId: true },
            });
            if (emailAccount?.userId) {
              candidateUserIds.add(emailAccount.userId);
            } else {
              const targetUser = await prisma.user.findFirst({
                where: { organizationId, email: recipientEmail },
                select: { id: true },
              });
              if (targetUser?.id) candidateUserIds.add(targetUser.id);
            }
          }
        } else if (normEvent === "COMMUNICATION.CALL_MISSED") {
          const call = await (prisma as any).call.findFirst({
            where: { id: aggregateId, organizationId },
            include: { contact: { select: { assignedToId: true } } },
          });
          if (call?.contact?.assignedToId) {
            candidateUserIds.add(call.contact.assignedToId);
          } else if (call?.createdById) {
            candidateUserIds.add(call.createdById);
          }
        }
      } else if (aggregateType === "PAYMENT" || aggregateType === "INVOICE") {
        if (payload?.createdById) {
          candidateUserIds.add(payload.createdById);
        }
        // Fallback: organization Admin/CEO users
        if (candidateUserIds.size === 0) {
          const financeAdmins = await prisma.user.findMany({
            where: {
              organizationId,
              role: { name: { in: ["ADMIN", "CEO"], mode: "insensitive" } },
            },
            select: { id: true },
          });
          for (const a of financeAdmins) candidateUserIds.add(a.id);
        }
      } else if (aggregateType === "HR") {
        const normEvent = (event.eventType || "").toUpperCase();
        if (normEvent === "HR.LEAVE_APPLIED") {
          const hrAdmins = await prisma.user.findMany({
            where: {
              organizationId,
              role: { name: { in: ["ADMIN", "HR_MANAGER", "HR"], mode: "insensitive" } },
            },
            select: { id: true },
          });
          for (const u of hrAdmins) candidateUserIds.add(u.id);
        } else if (
          normEvent === "HR.LEAVE_APPROVED" ||
          normEvent === "HR.LEAVE_REJECTED"
        ) {
          const leave = await (prisma as any).leaveRequest.findUnique({
            where: { id: aggregateId },
            include: { employee: { select: { userId: true, organizationId: true } } },
          });
          if (leave?.employee?.organizationId === organizationId && leave.employee.userId) {
            candidateUserIds.add(leave.employee.userId);
          }
        } else if (normEvent === "HR.PAYSLIP_GENERATED") {
          const payslip = await (prisma as any).payslip.findUnique({
            where: { id: aggregateId },
            include: { employee: { select: { userId: true, organizationId: true } } },
          });
          if (payslip?.employee?.organizationId === organizationId && payslip.employee.userId) {
            candidateUserIds.add(payslip.employee.userId);
          }
        }
      } else if (aggregateType === "MARKETING") {
        const marketingRoles = ["ADMIN", "MARKETING_MANAGER", "MARKETING_EXECUTIVE"];
        const marketingUsers = await prisma.user.findMany({
          where: {
            organizationId,
            role: { name: { in: marketingRoles, mode: "insensitive" } },
          },
          select: { id: true },
        });
        for (const u of marketingUsers) candidateUserIds.add(u.id);
      } else if (aggregateType === "DOCUMENT" || normEvent.startsWith("FILE.")) {
        const fileUpload = await (prisma as any).fileUpload.findFirst({
          where: { id: aggregateId, organizationId },
          select: { uploadedById: true },
        });
        if (fileUpload?.uploadedById) {
          candidateUserIds.add(fileUpload.uploadedById);
        }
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
