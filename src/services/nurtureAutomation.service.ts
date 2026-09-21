import { LeadActivityType, ActivityEntityType } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export async function startNurtureWorkflow(
  organizationId: string,
  userId: string,
  leadId: string,
  reason: string,
  automationTemplateId?: string
) {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    select: { id: true, status: true },
  });

  if (!lead) {
    throw AppError.notFound("Lead not found.");
  }

  const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const recentNurture = await prisma.leadActivity.findFirst({
    where: {
      leadId,
      message: { contains: "Nurture workflow started" },
      createdAt: { gte: twentyFourHoursAgo },
    },
  });

  if (recentNurture) {
    throw AppError.badRequest("Lead is already in an active nurture workflow.");
  }

  return prisma.$transaction(async (tx) => {
    let currentStatus = lead.status;
    if (lead.status === "DEAD" || lead.status === "LOST") {
      await tx.lead.update({
        where: { id: leadId },
        data: { status: "WARM" },
      });

      await tx.leadStatusHistory.create({
        data: {
          leadId,
          fromStatus: lead.status,
          toStatus: "WARM",
        },
      });
      currentStatus = "WARM";
    }

    await tx.leadActivity.create({
      data: {
        leadId,
        type: LeadActivityType.UPDATED,
        message: `Nurture workflow started. Reason: ${reason}`,
        createdById: userId,
        metadata: { reason, automationTemplateId, action: "NURTURE_START", recycledFrom: lead.status !== currentStatus ? lead.status : undefined },
      },
    });

    await tx.activity.create({
      data: {
        organizationId,
        entityType: ActivityEntityType.LEAD,
        entityId: leadId,
        type: "NURTURE_STARTED",
        message: `Nurture workflow started for lead.`,
        createdById: userId,
      },
    });

    return {
      success: true,
      message: "Nurture workflow started successfully.",
    };
  });
}
