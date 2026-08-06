import {
  ActivityEntityType,
  LeadActivityType,
  LeadStatus,
} from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import { assignLeadByRule } from "../assignmentEngine.service";
import { getActiveAssignmentRules } from "../assignmentRule.service";
import { notifyLeadAssigned } from "../notificationEvent.service";

async function ensureAssigneeInOrg(
  organizationId: string,
  assigneeId: string
) {
  const assignee = await prisma.user.findFirst({
    where: {
      id: assigneeId,
      organizationId,
    },
    select: {
      id: true,
    },
  });

  return !!assignee;
}

export async function bulkAssignLeads(
  organizationId: string,
  userId: string,
  ids: string[],
  assignedToId: string
) {
  const validAssignee = await ensureAssigneeInOrg(
    organizationId,
    assignedToId
  );

  if (!validAssignee) {
    throw AppError.badRequest(
      "Assignee does not belong to this organization."
    );
  }

  const leads = await prisma.lead.findMany({
    where: {
      id: {
        in: ids,
      },
      organizationId,
    },
    select: {
      id: true,
      assignedToId: true,
    },
  });

  const leadIds = leads.map(
    (lead) => lead.id
  );

  return prisma.$transaction(async (tx) => {
    await tx.lead.updateMany({
      where: {
        id: {
          in: leadIds,
        },
      },
      data: {
        assignedToId,
      },
    });

    if (leadIds.length > 0) {
      await tx.leadAssignment.createMany({
        data: leadIds.map((leadId) => ({
          leadId,
          assignedToId,
          assignedById: userId,
        })),
      });

      await tx.leadActivity.createMany({
        data: leadIds.map((leadId) => ({
          leadId,
          type: LeadActivityType.ASSIGNED,
          message: "Lead assigned in bulk",
          createdById: userId,
          metadata: {
            assignedToId,
            bulk: true,
          },
        })),
      });

      await tx.activity.createMany({
        data: leadIds.map((leadId) => ({
          organizationId,
          entityType:
            ActivityEntityType.LEAD,
          entityId: leadId,
          type: "BULK_ASSIGNED",
          message:
            "Lead assigned using bulk operation",
          createdById: userId,
          metadata: {
            assignedToId,
          },
        })),
});
    }

    return {
      success: true,
      affectedRows:
        leadIds.length,
    };
  });
}

/**
 * Bulk assign leads using the existing assignment rule engine.
 *
 * Distributes each selected lead to an assignee chosen by the active
 * assignment rule (Round Robin, Equal Distribution, Country, Language,
 * Pin Code, etc.). Reuses `assignLeadByRule` per lead — no new
 * assignment algorithm is introduced.
 *
 * Leads that do not match any active rule are returned in `skipped`.
 */
export async function bulkAssignLeadsByRule(
  organizationId: string,
  userId: string,
  ids: string[]
) {
  // Ignore deleted / cross-organization leads. Only leads that belong
  // to the current organization are considered for assignment.
  const leads = await prisma.lead.findMany({
    where: {
      id: {
        in: ids,
      },
      organizationId,
    },
    select: {
      id: true,

      // Used to skip leads that are already closed / converted. Reuses
      // the same status semantics as the existing assignment engine.
      status: true,
      assignedToId: true,
    },
});

  if (leads.length === 0) {
    throw AppError.notFound(
      "No valid leads found for the given ids.",
      ErrorCode.LEAD_NOT_FOUND
    );
  }

  // Fetch active assignment rules exactly once. The existing
  // assignment engine matches against these rules per lead, so we
  // only need to detect whether ANY active rule exists up-front.
  const activeRules = await getActiveAssignmentRules(organizationId);

  if (activeRules.length === 0) {
    throw AppError.conflict(
      "No active assignment rule is configured for this organization."
    );
}

  const assigned: Array<{
    leadId: string;
    assignedToId: string;
    assignmentRuleId: string;
    strategy: string;
  }> = [];

  const skipped: string[] = [];
  const failed: string[] = [];

  // Closed / converted leads must never be re-assigned. They are
  // excluded up-front and reported in `skipped`.
  const closedStatuses: LeadStatus[] = [
    LeadStatus.WON,
    LeadStatus.LOST,
    LeadStatus.DEAD,
  ];

  for (const lead of leads) {
    if (closedStatuses.includes(lead.status)) {
      skipped.push(lead.id);
      continue;
    }

    try {
      const result = await assignLeadByRule({
        leadId: lead.id,
        organizationId,
        createdById: userId,
      });

      if (result) {
        assigned.push({
          leadId: result.leadId,
          assignedToId: result.assignedToId,
          assignmentRuleId: result.assignmentRuleId,
          strategy: result.strategy,
        });

        // Emit a notification for each newly assigned lead so the
        // assignee is informed, matching the existing rule-based
        // assignment flow (assignmentRulesService.executeAssignmentRule).
        if (result.assignedToId !== userId) {
          try {
            await notifyLeadAssigned({
              organizationId,
              userId: result.assignedToId,
              leadId: result.leadId,
              leadName: `#${result.leadId}`,
              message: `You've been assigned a lead via bulk routing rules.`,
              metadata: {
                assignmentRuleId: result.assignmentRuleId,
                strategy: result.strategy,
                bulk: true,
              },
              actor: { id: userId },
            });
          } catch (e) {
            console.warn(
              "[bulkAssignLeadsByRule] Notification error:",
              e
            );
          }
        }
      } else {
        skipped.push(lead.id);
      }
    } catch (error) {
      failed.push(lead.id);
    }
  }

  return {
    success: true,
    affectedRows: assigned.length,
    assigned,
    skipped,
    failed,
  };
}

export async function bulkUpdateLeads(
  organizationId: string,
  userId: string,
  ids: string[],
  data: any
) {
  const leads = await prisma.lead.findMany({
    where: {
      id: {
        in: ids,
      },
      organizationId,
    },
    select: {
      id: true,
      status: true,
      assignedToId: true,
    },
  });

  const leadIds = leads.map(
    (lead) => lead.id
  );

  if (
    data.assignedToId
  ) {
    const validAssignee =
      await ensureAssigneeInOrg(
        organizationId,
        data.assignedToId
      );

    if (!validAssignee) {
      throw AppError.badRequest(
        "Assignee does not belong to this organization."
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    await tx.lead.updateMany({
      where: {
        id: {
          in: leadIds,
        },
      },
      data,
    });

    if (
      data.status
    ) {
      await tx.leadStatusHistory.createMany({
        data: leads.map(
          (lead) => ({
            leadId: lead.id,
            fromStatus:
              lead.status,
            toStatus:
              data.status,
          })
        ),
      });
    }

    if (
      data.assignedToId
    ) {
      await tx.leadAssignment.createMany({
        data: leadIds.map(
          (leadId) => ({
            leadId,
            assignedToId:
              data.assignedToId,
            assignedById:
              userId,
          })
        ),
      });
    }

    await tx.leadActivity.createMany({
      data: leadIds.map(
        (leadId) => ({
          leadId,
          type:
            LeadActivityType.UPDATED,
          message:
            "Lead updated in bulk",
          createdById:
            userId,
          metadata: {
            bulk: true,
          },
        })
      ),
    });

    await tx.activity.createMany({
      data: leadIds.map(
        (leadId) => ({
          organizationId,
          entityType:
            ActivityEntityType.LEAD,
          entityId:
            leadId,
          type:
            "BULK_UPDATED",
          message:
            "Lead updated using bulk operation",
          createdById:
            userId,
        })
      ),
    });

    return {
      success: true,
      affectedRows:
        leadIds.length,
    };
  });
}

export async function bulkDeleteLeads(
  organizationId: string,
  userId: string,
  ids: string[]
) {
  const leads = await prisma.lead.findMany({
    where: {
      id: {
        in: ids,
      },
      organizationId,
    },
    select: {
      id: true,
    },
  });

  const leadIds = leads.map(
    (lead) => lead.id
  );

  return prisma.$transaction(async (tx) => {
    await tx.leadTag.deleteMany({
      where: {
        leadId: {
          in: leadIds,
        },
      },
    });

    await tx.leadNote.deleteMany({
      where: {
        leadId: {
          in: leadIds,
        },
      },
    });

    await tx.leadActivity.deleteMany({
      where: {
        leadId: {
          in: leadIds,
        },
      },
    });

    await tx.leadStatusHistory.deleteMany({
      where: {
        leadId: {
          in: leadIds,
        },
      },
    });

    await tx.leadAssignment.deleteMany({
      where: {
        leadId: {
          in: leadIds,
        },
      },
    });

    await tx.lead.deleteMany({
      where: {
        id: {
          in: leadIds,
        },
      },
    });

    await tx.activity.createMany({
      data: leadIds.map(
        (leadId) => ({
          organizationId,
          entityType:
            ActivityEntityType.LEAD,
          entityId:
            leadId,
          type:
            "BULK_DELETED",
          message:
            "Lead deleted using bulk operation",
          createdById:
            userId,
          metadata: {
            deletedBy:
              userId,
          },
        })
      ),
    });

    return {
      success: true,
      affectedRows:
        leadIds.length,
    };
  });
}