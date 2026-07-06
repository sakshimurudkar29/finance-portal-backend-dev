import { prisma } from "../lib/prisma";
import { UpdateLeadScoreConfigInput } from "../validators/lead.validator";

const DEFAULT_SOURCE_WEIGHTS: Record<string, number> = {
  Referral: 30,
  Website: 20,
  LinkedIn: 18,
  Facebook: 12,
  ColdCall: 8,
};

const DEFAULT_STATUS_WEIGHTS: Record<string, number> = {
  NEW: 10,
  WARM: 20,
  HOT: 30,
  WON: 40,
  LOST: 0,
  DEAD: 0,
};

export async function getLeadScoreConfig(
  organizationId: string
) {
  let config = await prisma.leadScoreConfig.findUnique({
    where: {
      organizationId,
    },
  });

  if (!config) {
    config = await prisma.leadScoreConfig.create({
      data: {
        organizationId,
        sourceWeights: DEFAULT_SOURCE_WEIGHTS,
        statusWeights: DEFAULT_STATUS_WEIGHTS,
        emailWeight: 2,
        callWeight: 5,
        meetingWeight: 10,
        assignedWeight: 5,
        newLeadWeight: 10,
        agingPenaltyPerDay: 1,
      },
    });
  }

  return config;
}

export async function updateLeadScoreConfig(
  organizationId: string,
  input: UpdateLeadScoreConfigInput
) {
  await getLeadScoreConfig(organizationId);

  return prisma.leadScoreConfig.update({
    where: {
      organizationId,
    },
    data: {
      ...(input.sourceWeights !== undefined && {
        sourceWeights: input.sourceWeights,
      }),
      ...(input.statusWeights !== undefined && {
        statusWeights: input.statusWeights,
      }),
      ...(input.emailWeight !== undefined && {
        emailWeight: input.emailWeight,
      }),
      ...(input.callWeight !== undefined && {
        callWeight: input.callWeight,
      }),
      ...(input.meetingWeight !== undefined && {
        meetingWeight: input.meetingWeight,
      }),
      ...(input.assignedWeight !== undefined && {
        assignedWeight: input.assignedWeight,
      }),
      ...(input.newLeadWeight !== undefined && {
        newLeadWeight: input.newLeadWeight,
      }),
      ...(input.agingPenaltyPerDay !== undefined && {
        agingPenaltyPerDay: input.agingPenaltyPerDay,
      }),
    },
  });
}