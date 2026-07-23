import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  CreateAssignmentRuleInput,
  ListAssignmentRuleInput,
} from "../validators/assignmentRule.validator";

export async function createAssignmentRule(
  organizationId: string,
  input: CreateAssignmentRuleInput
) {
  return prisma.leadAssignmentRule.create({
    data: {
      organizationId,
      name: input.name,
      strategy: input.strategy,
      status: input.status,
      priority: input.priority,
      territories: input.territories,
      products: input.products,
      cities: input.cities,
      states: input.states,
      countries: input.countries,
      languages: input.languages,
      pinCodes: input.pinCodes,
      minBudget: input.minBudget,
      maxBudget: input.maxBudget,
      assigneeIds: input.assigneeIds,
    },
  });
}

export async function listAssignmentRules(
  organizationId: string,
  input: ListAssignmentRuleInput
) {
  const where: Prisma.LeadAssignmentRuleWhereInput = {
    organizationId,
  };

  if (input.status) {
    where.status = input.status;
  }

  if (input.strategy) {
    where.strategy = input.strategy;
  }

  return prisma.leadAssignmentRule.findMany({
    where,
    orderBy: [
      {
        priority: "asc",
      },
      {
        createdAt: "desc",
      },
    ],
  });
}

export async function getAssignmentRuleById(
  organizationId: string,
  ruleId: string
) {
  return prisma.leadAssignmentRule.findFirst({
    where: {
      id: ruleId,
      organizationId,
    },
  });
}

export async function getActiveAssignmentRules(
  organizationId: string
) {
  return prisma.leadAssignmentRule.findMany({
    where: {
      organizationId,
      status: "ACTIVE",
    },
    orderBy: [
      {
        priority: "asc",
      },
      {
        createdAt: "asc",
      },
    ],
  });
}

export async function assignmentRuleExists(
  organizationId: string,
  name: string
) {
  return prisma.leadAssignmentRule.findFirst({
    where: {
      organizationId,
      name,
    },
    select: {
      id: true,
    },
  });
}

export async function validateAssignmentRuleAssignees(
  organizationId: string,
  assigneeIds: string[]
) {
  const users = await prisma.user.findMany({
    where: {
      organizationId,
      id: {
        in: assigneeIds,
      },
    },
    select: {
      id: true,
    },
  });

  return users.length === assigneeIds.length;
}

export async function updateRoundRobinState(
  ruleId: string,
  lastAssignedIndex: number
) {
  return prisma.leadAssignmentRule.update({
    where: {
      id: ruleId,
    },
    data: {
      lastAssignedIndex,
      assignmentCount: {
        increment: 1,
      },
    },
  });
}