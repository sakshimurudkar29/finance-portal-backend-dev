import {
  LeadAssignmentStrategy,
} from "@prisma/client";
import { prisma } from "../lib/prisma";

type CreateAssignmentHistoryInput = {
  organizationId: string;
  leadId: string;
  assignmentRuleId?: string | null;
  strategy: LeadAssignmentStrategy;
  assignedToId: string;
  assignedById?: string | null;
  country?: string | null;
  language?: string | null;
  pinCode?: string | null;
  reason?: string | null;
};

export async function createAssignmentHistory(
  input: CreateAssignmentHistoryInput
) {
  return prisma.leadAssignmentHistory.create({
    data: {
      organizationId: input.organizationId,
      leadId: input.leadId,
      assignmentRuleId: input.assignmentRuleId,
      strategy: input.strategy,
      assignedToId: input.assignedToId,
      assignedById: input.assignedById,
      country: input.country,
      language: input.language,
      pinCode: input.pinCode,
      reason: input.reason,
    },
  });
}

export async function getLeadAssignmentHistory(
  organizationId: string
) {
  return prisma.leadAssignmentHistory.findMany({
    where: {
      organizationId,
    },
    include: {
      lead: {
        select: {
          id: true,
          name: true,
          company: true,
        },
      },
      assignedTo: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      assignedBy: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      assignmentRule: {
        select: {
          id: true,
          name: true,
        },
      },
    },
    orderBy: {
      createdAt: "desc",
    },
  });
}