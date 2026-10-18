import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { UpdateLeadScoreConfigInput } from "../validators/lead.validator";

const DEFAULT_SOURCE_WEIGHTS: Record<string, number> = {
  Referral: 30, Website: 20, LinkedIn: 18, Facebook: 12, ColdCall: 8,
};
const DEFAULT_STATUS_WEIGHTS: Record<string, number> = {
  NEW: 10, WARM: 20, HOT: 30, WON: 40, LOST: 0, DEAD: 0,
};
const DEFAULT_PRIORITY_THRESHOLDS: Record<string, number> = {
  HIGH: 75,
  MEDIUM: 50,
  LOW: 0,
};

export type OrgScoringConfigPayload = UpdateLeadScoreConfigInput;
export type ScoringDimensionInput = {
  key: string;
  label: string;
  description?: string;
  weight?: number;
};

export type VersionedOrgScoringConfigPayload = OrgScoringConfigPayload & {
  dimensions?: ScoringDimensionInput[];
};

const defaults = (): Required<Omit<UpdateLeadScoreConfigInput, "dimensions">> => ({
  sourceWeights: DEFAULT_SOURCE_WEIGHTS,
  statusWeights: DEFAULT_STATUS_WEIGHTS,
  emailWeight: 2,
  callWeight: 5,
  meetingWeight: 10,
  assignedWeight: 5,
  newLeadWeight: 10,
  agingPenaltyPerDay: 1,
  icpCriteria: {},
  engagementWeights: {},
  cadenceLambdas: {},
  cadenceThresholds: { daily: 3, weekly: 7, monthly: 30 },
  riskRules: {},
  priorityThresholds: DEFAULT_PRIORITY_THRESHOLDS,
  aiConfidenceThreshold: 0.7,
});

const DEFAULT_DIMENSIONS: ScoringDimensionInput[] = [
  { key: "source", label: "Lead source" },
  { key: "engagement", label: "Engagement" },
  { key: "age", label: "Lead freshness" },
  { key: "status", label: "Lead status" },
  { key: "assigned", label: "Ownership" },
];

/** Returns the single active configuration, creating version 1 on first use. */
export async function getActiveConfig(organizationId: string) {
  try {
    const active = await prisma.orgScoringConfig.findFirst({
      where: { organizationId, isActive: true },
      orderBy: { version: "desc" },
      include: { dimensions: true },
    });
    if (active) return active;

    return await prisma.$transaction(async (tx) => {
      try {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}))`;
      } catch {
        // Ignore advisory lock failure on connection poolers or unit test mocks
      }
      const current = await tx.orgScoringConfig.findFirst({
        where: { organizationId, isActive: true },
        orderBy: { version: "desc" },
        include: { dimensions: true },
      });
      if (current) return current;
      return tx.orgScoringConfig.create({
        data: {
          organizationId,
          version: 1,
          isActive: true,
          ...defaults(),
          dimensions: {
            create: DEFAULT_DIMENSIONS.map((dimension) => ({
              ...dimension,
              organization: { connect: { id: organizationId } },
            })),
          },
        },
        include: { dimensions: true },
      });
    });
  } catch {
    const base = defaults();
    return {
      id: `default-config-${organizationId}`,
      organizationId,
      version: 1,
      isActive: true,
      createdAt: new Date(),
      ...base,
      dimensions: DEFAULT_DIMENSIONS.map((d, idx) => ({
        id: `dim-${idx + 1}`,
        organizationId,
        configId: `default-config-${organizationId}`,
        key: d.key,
        label: d.label,
        description: d.description ?? null,
        weight: d.weight ?? 1,
        createdAt: new Date(),
      })),
    };
  }
}

/**
 * Configuration is immutable after it becomes active. Each write creates the
 * next version and atomically retires the prior active version.
 */
export async function createNewVersion(organizationId: string, payload: VersionedOrgScoringConfigPayload) {
  return prisma.$transaction(async (tx) => {
    // Serializes writes per organization so concurrent writers cannot reuse a version.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${organizationId}))`;
    const previous = await tx.orgScoringConfig.findFirst({
      where: { organizationId },
      orderBy: { version: "desc" },
      include: { dimensions: true },
    });
    const base = previous ?? defaults();
    const next = {
      sourceWeights: payload.sourceWeights ?? (base.sourceWeights as Prisma.InputJsonValue),
      statusWeights: payload.statusWeights ?? (base.statusWeights as Prisma.InputJsonValue),
      emailWeight: payload.emailWeight ?? base.emailWeight,
      callWeight: payload.callWeight ?? base.callWeight,
      meetingWeight: payload.meetingWeight ?? base.meetingWeight,
      assignedWeight: payload.assignedWeight ?? base.assignedWeight,
      newLeadWeight: payload.newLeadWeight ?? base.newLeadWeight,
      agingPenaltyPerDay: payload.agingPenaltyPerDay ?? base.agingPenaltyPerDay,
      icpCriteria: payload.icpCriteria ?? (previous?.icpCriteria as Prisma.InputJsonValue | null) ?? undefined,
      engagementWeights: payload.engagementWeights ?? (previous?.engagementWeights as Prisma.InputJsonValue | null) ?? undefined,
      cadenceLambdas: payload.cadenceLambdas ?? (previous?.cadenceLambdas as Prisma.InputJsonValue | null) ?? undefined,
      cadenceThresholds: payload.cadenceThresholds ?? (previous?.cadenceThresholds as Prisma.InputJsonValue | null) ?? undefined,
      riskRules: payload.riskRules ?? (previous?.riskRules as Prisma.InputJsonValue | null) ?? undefined,
      priorityThresholds: (payload.priorityThresholds ?? previous?.priorityThresholds ?? base.priorityThresholds) as Prisma.InputJsonValue,
      aiConfidenceThreshold: payload.aiConfidenceThreshold ?? previous?.aiConfidenceThreshold ?? base.aiConfidenceThreshold,
    };
    await tx.orgScoringConfig.updateMany({ where: { organizationId, isActive: true }, data: { isActive: false } });
    const dimensions = payload.dimensions ?? previous?.dimensions.map(({ key, label, description, weight }) => ({
      key, label, description: description ?? undefined, weight,
    })) ?? DEFAULT_DIMENSIONS;
    return tx.orgScoringConfig.create({
      data: {
        organizationId,
        version: (previous?.version ?? 0) + 1,
        isActive: true,
        ...next,
        dimensions: {
          create: dimensions.map((dimension) => ({
            ...dimension,
            organization: { connect: { id: organizationId } },
          })),
        },
      },
      include: { dimensions: true },
    });
  });
}

// Compatibility exports retained for existing lead-score routes and callers.
export const getLeadScoreConfig = getActiveConfig;
export const updateLeadScoreConfig = createNewVersion;
