import { LeadActivityType } from "@prisma/client";
import { computeDecay, resolveCadenceValue } from "./decay.service";

export type EngagementActivity = { type: LeadActivityType; createdAt: Date };
export type EngagementScore = { score: number; lambda: number; contributions: Array<{ type: LeadActivityType; contribution: number; daysSince: number }> };

const DEFAULT_WEIGHTS: Partial<Record<LeadActivityType, number>> = { CREATED: 1, NOTE_ADDED: 3, STATUS_CHANGED: 2, ASSIGNED: 1 };
const DEFAULT_LAMBDAS: Record<string, number> = { daily: 0.3, weekly: 0.08, monthly: 0.025 };

export function scoreLeadEngagement(activities: EngagementActivity[], cadence = "weekly", lambdas: Record<string, number> = {}, weights: Partial<Record<LeadActivityType, number>> = {}, now = new Date()): EngagementScore {
  const lambda = resolveCadenceValue(lambdas, cadence, DEFAULT_LAMBDAS[cadence] ?? DEFAULT_LAMBDAS.weekly);
  const contributions = activities.map((activity) => {
    const daysSince = Math.max(0, (now.getTime() - activity.createdAt.getTime()) / 86_400_000);
    const activityWeight = weights[activity.type] ?? DEFAULT_WEIGHTS[activity.type] ?? 1;
    return { type: activity.type, daysSince, contribution: computeDecay(activityWeight, daysSince, lambda) };
  });
  return { score: Math.round(contributions.reduce((sum, item) => sum + item.contribution, 0) * 100) / 100, lambda, contributions };
}
