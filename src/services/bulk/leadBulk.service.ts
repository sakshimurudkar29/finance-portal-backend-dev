import {
  ActivityEntityType,
  LeadActivityType,
  LeadStatus,
} from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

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