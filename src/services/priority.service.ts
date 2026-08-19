import { Prisma } from "@prisma/client";
import { getActiveConfig } from "./leadScoreConfig.service";
import {
  persistPrioritySnapshot,
  PriorityFactorEvidenceInput,
} from "./snapshot.service";

export interface PriorityFactor {
  key: string;
  score: number;
  maxScore: number;
  evidence: Record<string, unknown>;
  signalId?: string | null;
}

export interface PriorityScore {
  score: number;
  maxScore: number;
  tier: string;
  factors: PriorityFactorEvidenceInput[];
}

type ConfigDimension = { id: string; key: string; weight: number };

function priorityThresholds(value: Prisma.JsonValue | null): Array<[string, number]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Priority tier thresholds must be configured before calculating priority.");
  }

  const entries = Object.entries(value).filter(
    (entry): entry is [string, number] =>
      typeof entry[1] === "number" && Number.isFinite(entry[1])
  );

  if (!entries.length) {
    throw new Error("Priority tier thresholds must contain at least one tier.");
  }

  return entries.sort(([, left], [, right]) => right - left);
}

function resolveTier(score: number, thresholds: Array<[string, number]>): string {
  const tier = thresholds.find(([, minimum]) => score >= minimum)?.[0];
  if (!tier) {
    throw new Error("Priority thresholds do not define a tier for this score.");
  }
  return tier;
}

/**
 * Computes the weighted final score from the configured dimensions. Tier
 * boundaries are read exclusively from the configuration supplied by the org.
 */
export function calculatePriorityScore(
  factors: PriorityFactor[],
  dimensions: ConfigDimension[],
  thresholds: Array<[string, number]>
): PriorityScore {
  if (!factors.length) throw new Error("At least one priority factor is required.");

  const configured = new Map(dimensions.map((dimension) => [dimension.key, dimension]));
  const weighted = factors.map((factor) => {
    const dimension = configured.get(factor.key);
    if (!dimension) throw new Error(`No scoring dimension is configured for "${factor.key}".`);
    if (!Number.isFinite(factor.score) || !Number.isFinite(factor.maxScore) || factor.maxScore <= 0) {
      throw new Error(`Priority factor "${factor.key}" has an invalid score range.`);
    }
    if (!Number.isFinite(dimension.weight) || dimension.weight <= 0) {
      throw new Error(`Scoring dimension "${factor.key}" must have a positive weight.`);
    }
    const normalized = Math.max(0, Math.min(100, (factor.score / factor.maxScore) * 100));
    return { factor, dimension, normalized, contribution: normalized * dimension.weight };
  });

  const weightTotal = weighted.reduce((sum, item) => sum + item.dimension.weight, 0);
  const score = Math.round((weighted.reduce((sum, item) => sum + item.contribution, 0) / weightTotal) * 100) / 100;

  return {
    score,
    maxScore: 100,
    tier: resolveTier(score, thresholds),
    factors: weighted.map((item) => ({
      factorKey: item.factor.key,
      contribution: Math.round(item.contribution / weightTotal * 100) / 100,
      dimensionId: item.dimension.id,
      signalId: item.factor.signalId,
      evidence: { ...item.factor.evidence, rawScore: item.factor.score, maxScore: item.factor.maxScore, normalizedScore: item.normalized, weight: item.dimension.weight },
    })),
  };
}

/** Calculates and immediately persists the immutable priority score and all evidence. */
export async function calculateLeadPriority(
  organizationId: string,
  leadId: string,
  factors: PriorityFactor[]
): Promise<PriorityScore & { snapshotId: string; generatedAt: Date }> {
  const config = await getActiveConfig(organizationId);
  const priority = calculatePriorityScore(
    factors,
    config.dimensions,
    priorityThresholds(config.priorityThresholds)
  );
  const snapshot = await persistPrioritySnapshot({
    organizationId,
    leadId,
    configId: config.id,
    totalScore: priority.score,
    maxScore: priority.maxScore,
    factors: priority.factors,
  });

  return { ...priority, snapshotId: snapshot.id, generatedAt: snapshot.generatedAt };
}
