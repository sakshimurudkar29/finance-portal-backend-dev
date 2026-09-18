import { LeadStatus, LeadActivityType, ActivityEntityType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const VALID_LIFECYCLE_TRANSITIONS: Record<LeadStatus, LeadStatus[]> = {
  NEW: [LeadStatus.WARM, LeadStatus.HOT, LeadStatus.DEAD, LeadStatus.WON, LeadStatus.LOST],
  WARM: [LeadStatus.HOT, LeadStatus.DEAD, LeadStatus.WON, LeadStatus.LOST],
  HOT: [LeadStatus.DEAD, LeadStatus.WON, LeadStatus.LOST],
  DEAD: [LeadStatus.NEW, LeadStatus.WARM], // Recycling
  LOST: [LeadStatus.NEW, LeadStatus.WARM], // Recycling
  WON: [LeadStatus.NEW, LeadStatus.WARM], // Recycling / upsell
};

export async function transitionLeadLifecycle(
  organizationId: string,
  userId: string,
  leadId: string,
  toStatus: LeadStatus,
  reason?: string
) {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    select: { id: true, status: true },
  });

  if (!lead) {
    throw AppError.notFound("Lead not found.");
  }

  const fromStatus = lead.status;

  if (fromStatus === toStatus) {
    return { success: true, message: "Lead is already in this status." };
  }

  const allowedTransitions = VALID_LIFECYCLE_TRANSITIONS[fromStatus as LeadStatus] || [];
  if (!allowedTransitions.includes(toStatus)) {
    throw AppError.badRequest(`Invalid lifecycle transition from ${fromStatus} to ${toStatus}.`);
  }

  return prisma.$transaction(async (tx) => {
    const updatedLead = await tx.lead.update({
      where: { id: leadId },
      data: { status: toStatus },
    });

    await tx.leadStatusHistory.create({
      data: {
        leadId,
        fromStatus,
        toStatus,
      },
    });

    await tx.leadActivity.create({
      data: {
        leadId,
        type: LeadActivityType.STATUS_CHANGED,
        message: `Lifecycle transition: ${fromStatus} -> ${toStatus}${reason ? ` (${reason})` : ""}`,
        createdById: userId,
        metadata: { fromStatus, toStatus, reason },
      },
    });

    await tx.activity.create({
      data: {
        organizationId,
        entityType: ActivityEntityType.LEAD,
        entityId: leadId,
        type: "LIFECYCLE_TRANSITION",
        message: `Lead transitioned to ${toStatus}`,
        createdById: userId,
      },
    });

    return {
      success: true,
      data: updatedLead,
    };
  });
}
