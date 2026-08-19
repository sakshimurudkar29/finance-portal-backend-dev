import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";

export interface PriorityFactorEvidenceInput {
  factorKey: string;
  contribution: number;
  evidence: Record<string, unknown>;
  dimensionId?: string | null;
  signalId?: string | null;
}

export interface PersistPrioritySnapshotInput {
  organizationId: string;
  leadId: string;
  configId: string;
  totalScore: number;
  maxScore: number;
  factors: PriorityFactorEvidenceInput[];
  generatedAt?: Date;
}

/** Stores an immutable priority result and evidence for every scored factor. */
export async function persistPrioritySnapshot(input: PersistPrioritySnapshotInput) {
  return prisma.leadScoreSnapshot.create({
    data: {
      organizationId: input.organizationId,
      leadId: input.leadId,
      configId: input.configId,
      totalScore: input.totalScore,
      maxScore: input.maxScore,
      generatedAt: input.generatedAt,
      evidence: {
        create: input.factors.map((factor) => ({
          factorKey: factor.factorKey,
          contribution: factor.contribution,
          evidence: factor.evidence as Prisma.InputJsonValue,
          dimensionId: factor.dimensionId ?? null,
          signalId: factor.signalId ?? null,
        })),
      },
    },
    include: { evidence: true },
  });
}

export interface PrioritySnapshotDateRange {
  organizationId: string;
  leadId: string;
  from?: Date;
  to?: Date;
}

/** Returns priority snapshots and their factor evidence within an inclusive date range. */
export async function getPrioritySnapshotsByDateRange(input: PrioritySnapshotDateRange) {
  if (input.from && input.to && input.from > input.to) {
    throw new Error("The snapshot start date must not be after the end date.");
  }

  return prisma.leadScoreSnapshot.findMany({
    where: {
      organizationId: input.organizationId,
      leadId: input.leadId,
      generatedAt: {
        ...(input.from ? { gte: input.from } : {}),
        ...(input.to ? { lte: input.to } : {}),
      },
    },
    include: { evidence: true, config: { select: { version: true } } },
    orderBy: { generatedAt: "asc" },
  });
}
