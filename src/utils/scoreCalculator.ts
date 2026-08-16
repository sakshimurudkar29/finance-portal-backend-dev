import { LeadStatus } from "@prisma/client";
import { computeDecay, resolveCadenceValue } from "../services/decay.service";

export type ScoreConfig = {
  sourceWeights: Record<string, number>;
  statusWeights: Record<string, number>;
  emailWeight: number;
  callWeight: number;
  meetingWeight: number;
  assignedWeight: number;
  newLeadWeight: number;
  agingPenaltyPerDay: number;
  cadenceLambdas?: Record<string, number>;
};

export type LeadScoreInput = {
  source: string | null;
  status: LeadStatus;
  assignedToId: string | null;
  createdAt: Date;
  emailCount: number;
  callCount: number;
  meetingCount: number;
};

export type LeadScoreBreakdown = {
  source: number;
  engagement: number;
  age: number;
  status: number;
  assigned: number;
  total: number;
};

function calculateSourceScore(
  source: string | null,
  config: ScoreConfig
): number {
  if (!source) return 0;

  return config.sourceWeights[source] ?? 0;
}

function calculateStatusScore(
  status: LeadStatus,
  config: ScoreConfig
): number {
  return config.statusWeights[status] ?? 0;
}

function calculateEngagementScore(
  input: LeadScoreInput,
  config: ScoreConfig
): number {
  return (
    input.emailCount * config.emailWeight +
    input.callCount * config.callWeight +
    input.meetingCount * config.meetingWeight
  );
}

function calculateAgeScore(
  createdAt: Date,
  config: ScoreConfig
): number {
  const ageInDays = Math.max(
    0,
    Math.floor(
      (Date.now() - createdAt.getTime()) /
        (1000 * 60 * 60 * 24)
    )
  );

  // Retained agingPenaltyPerDay only for legacy configurations; new versions
  // select their freshness decay from cadenceLambdas (default cadence: weekly).
  const lambda = resolveCadenceValue(config.cadenceLambdas, "freshness", config.agingPenaltyPerDay);
  return computeDecay(config.newLeadWeight, ageInDays, lambda);
}

function calculateAssignmentScore(
  assignedToId: string | null,
  config: ScoreConfig
): number {
  return assignedToId
    ? config.assignedWeight
    : 0;
}

export function calculateLeadScore(
  input: LeadScoreInput,
  config: ScoreConfig
): LeadScoreBreakdown {
  const source =
    calculateSourceScore(
      input.source,
      config
    );

  const engagement =
    calculateEngagementScore(
      input,
      config
    );

  const age =
    calculateAgeScore(
      input.createdAt,
      config
    );

  const status =
    calculateStatusScore(
      input.status,
      config
    );

  const assigned =
    calculateAssignmentScore(
      input.assignedToId,
      config
    );

  const total =
    source +
    engagement +
    age +
    status +
    assigned;

  return {
    source,
    engagement,
    age,
    status,
    assigned,
    total,
  };
}
