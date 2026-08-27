import { computeDecay } from "./decay.service";

export type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export interface AiRiskEvidence { score: number; confidence: number; reason?: string }
export interface RiskInput { daysSinceActivity: number; inactivityThresholdDays: number; lambda: number; negativeSentimentCount: number; missedFollowUpCount: number; aiEvidence?: AiRiskEvidence[]; aiConfidenceThreshold?: number }
export interface RiskScore { score: number; level: RiskLevel; reasons: string[]; deterministicScore: number; aiContribution: number }

export function scoreLeadRisk(input: RiskInput): RiskScore {
  const reasons: string[] = [];
  const inactivity = input.daysSinceActivity > input.inactivityThresholdDays
    ? Math.min(40, 40 * (1 - computeDecay(1, input.daysSinceActivity - input.inactivityThresholdDays, input.lambda))) : 0;
  if (inactivity) reasons.push(`No activity for ${Math.floor(input.daysSinceActivity)} days (threshold: ${input.inactivityThresholdDays}).`);
  const sentiment = Math.min(30, input.negativeSentimentCount * 15);
  if (sentiment) reasons.push(`${input.negativeSentimentCount} negative sentiment signal(s).`);
  const missedFollowUps = Math.min(30, input.missedFollowUpCount * 15);
  if (missedFollowUps) reasons.push(`${input.missedFollowUpCount} missed follow-up(s).`);
  const deterministicScore = inactivity + sentiment + missedFollowUps;
  const accepted = (input.aiEvidence ?? []).filter((item) => item.confidence >= (input.aiConfidenceThreshold ?? 0.7) && item.score >= 0 && item.score <= 1);
  const aiContribution = accepted.length ? Math.min(35, accepted.reduce((sum, item) => sum + item.score * 35, 0) / accepted.length) : 0;
  reasons.push(...accepted.map((item) => item.reason ?? "AI risk evidence accepted."));
  const score = Math.round(Math.min(100, deterministicScore + aiContribution) * 100) / 100;
  const level: RiskLevel = score >= 75 ? "CRITICAL" : score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW";
  return { score, level, reasons, deterministicScore, aiContribution };
}
