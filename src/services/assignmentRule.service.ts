import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  CreateAssignmentRuleInput,
  ListAssignmentRuleInput,
  UpdateAssignmentRuleInput,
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

export async function updateAssignmentRule(
  organizationId: string,
  ruleId: string,
  input: UpdateAssignmentRuleInput
) {
  const existing = await prisma.leadAssignmentRule.findFirst({
    where: {
      id: ruleId,
      organizationId,
    },
  });

  if (!existing) {
    throw new Error("Assignment rule not found.");
  }

  return prisma.leadAssignmentRule.update({
    where: {
      id: ruleId,
    },
    data: {
      ...(input.name !== undefined && {
        name: input.name,
      }),
      ...(input.strategy !== undefined && {
        strategy: input.strategy,
      }),
      ...(input.status !== undefined && {
        status: input.status,
      }),
      ...(input.priority !== undefined && {
        priority: input.priority,
      }),
      ...(input.territories !== undefined && {
        territories: input.territories,
      }),
      ...(input.products !== undefined && {
        products: input.products,
      }),
      ...(input.cities !== undefined && {
        cities: input.cities,
      }),
      ...(input.states !== undefined && {
        states: input.states,
      }),
      ...(input.countries !== undefined && {
        countries: input.countries,
      }),
      ...(input.languages !== undefined && {
        languages: input.languages,
      }),
      ...(input.pinCodes !== undefined && {
        pinCodes: input.pinCodes,
      }),
      ...(input.minBudget !== undefined && {
        minBudget: input.minBudget,
      }),
      ...(input.maxBudget !== undefined && {
        maxBudget: input.maxBudget,
      }),
      ...(input.assigneeIds !== undefined && {
        assigneeIds: input.assigneeIds,
      }),
    },
  });
}

export async function deleteAssignmentRule(
  organizationId: string,
  ruleId: string
) {
  const existing = await prisma.leadAssignmentRule.findFirst({
    where: {
      id: ruleId,
      organizationId,
    },
  });

  if (!existing) {
    throw new Error("Assignment rule not found.");
  }

  await prisma.leadAssignmentRule.delete({
    where: {
      id: ruleId,
    },
  });

  return {
    success: true,
  };
}