import { Prisma } from "@prisma/client";
import { LeadIntelligenceResponseDTO } from "../contracts/leadSignal.contract";
import { prisma } from "../lib/prisma";
import { AiLeadSuggestion } from "./ai/leadIntelligenceAdapter.service";
import { scoreLeadEngagement, EngagementScore } from "./engagementScore.service";
import { IcpCriteria, FitScore, scoreLeadFit } from "./fitScore.service";
import { getActiveConfig } from "./leadScoreConfig.service";
import { AiIntentEvidence, IntentSignals, IntentScore, scoreIntent } from "./intentScore.service";
import { calculateMomentum, MomentumScore } from "./momentum.service";
import { AiRiskEvidence, RiskScore, scoreLeadRisk } from "./riskScore.service";
import { resolveCadenceValue } from "./decay.service";

export type LeadIntelligenceScoring = { leadName: string; configId: string; configVersion: number; fit: FitScore; engagement: EngagementScore; intent: IntentScore; momentum: MomentumScore; risk: RiskScore; total: number };

const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const asNumber = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0;
const evidenceArray = <T>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];

export async function scoreLeadIntelligence(organizationId: string, leadId: string, cadence = process.env.LEAD_ENGAGEMENT_CADENCE ?? "weekly"): Promise<LeadIntelligenceScoring> {
  const config = await getActiveConfig(organizationId);
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    include: { activities: { orderBy: { createdAt: "desc" }, take: 500 }, signals: { orderBy: { occurredAt: "desc" }, take: 500 }, followUps: true },
  });
  if (!lead) throw new Error("Lead not found");
  const fit = scoreLeadFit(lead, (config.icpCriteria as IcpCriteria | null) ?? {});
  const engagement = scoreLeadEngagement(
    lead.activities,
    cadence,
    (config.cadenceLambdas as Record<string, number> | null) ?? {},
    (config.engagementWeights as Record<string, number> | null) ?? {},
  );
  const signalPayloads = lead.signals.map((signal) => asRecord(signal.payload));
  const deterministicSignals: IntentSignals = signalPayloads.reduce<IntentSignals>((result, payload) => ({
    pageViews: (result.pageViews ?? 0) + asNumber(payload.pageViews),
    pricingChecks: (result.pricingChecks ?? 0) + asNumber(payload.pricingChecks),
    demoRequests: (result.demoRequests ?? 0) + asNumber(payload.demoRequests),
  }), {});
  const confidenceThreshold = config.aiConfidenceThreshold ?? 0.7;
  const intentEvidence = signalPayloads.flatMap((payload) => evidenceArray<AiIntentEvidence>(payload.intentEvidence ?? payload.aiIntentEvidence));
  const intent = scoreIntent(deterministicSignals, intentEvidence, confidenceThreshold);
  const momentum = calculateMomentum(lead.signals.map((signal) => signal.occurredAt));
  const now = new Date();
  const mostRecentActivity = lead.activities[0]?.createdAt ?? lead.createdAt;
  const cadenceThresholds = config.cadenceThresholds as Record<string, number> | null;
  const inactivityThresholdDays = resolveCadenceValue(cadenceThresholds, cadence, 7);
  const lambda = resolveCadenceValue(config.cadenceLambdas as Record<string, number> | null, cadence, 0.08);
  const negativeSentimentCount = signalPayloads.filter((payload) => String(payload.sentiment ?? "").toUpperCase() === "NEGATIVE").length;
  const missedFollowUpCount = lead.followUps.filter((followUp) => followUp.nextFollowUpAt && followUp.nextFollowUpAt < now && followUp.status !== "COMPLETED").length;
  const riskEvidence = signalPayloads.flatMap((payload) => evidenceArray<AiRiskEvidence>(payload.riskEvidence ?? payload.aiRiskEvidence));
  const risk = scoreLeadRisk({
    daysSinceActivity: Math.max(0, (now.getTime() - mostRecentActivity.getTime()) / 86_400_000), inactivityThresholdDays, lambda,
    negativeSentimentCount, missedFollowUpCount, aiEvidence: riskEvidence, aiConfidenceThreshold: confidenceThreshold,
  });
  // Engagement is bounded only when blended; its raw score remains available in evidence.
  const total = Math.round((fit.score * 0.7 + Math.min(100, engagement.score) * 0.3) * 100) / 100;
  return { leadName: lead.name, configId: config.id, configVersion: config.version, fit, engagement, intent, momentum, risk, total };
}

export async function saveLeadIntelligenceSnapshot(organizationId: string, leadId: string, scoring: LeadIntelligenceScoring, aiSuggestions: AiLeadSuggestion[], signalId?: string): Promise<LeadIntelligenceResponseDTO> {
  const evidence = [
    ...scoring.fit.factors.map((factor) => ({ factorKey: `fit.${factor.factor}`, contribution: factor.contribution, evidence: factor })),
    ...scoring.engagement.contributions.map((item) => ({ factorKey: `engagement.${item.type}`, contribution: item.contribution, evidence: { ...item, lambda: scoring.engagement.lambda } })),
    { factorKey: "intent", contribution: scoring.intent.score, evidence: scoring.intent },
    { factorKey: "momentum", contribution: scoring.momentum.change, evidence: scoring.momentum },
    { factorKey: "risk", contribution: scoring.risk.score, evidence: scoring.risk },
  ];
  const snapshot = await prisma.leadScoreSnapshot.create({
    data: {
      organizationId, leadId, configId: scoring.configId, totalScore: scoring.total, maxScore: 100,
      evidence: { create: evidence.map((item) => ({ ...item, signalId, evidence: item.evidence as Prisma.InputJsonValue })) },
      suggestions: { create: aiSuggestions.map((item) => ({ action: item.action, rationale: item.rationale, priority: item.priority, metadata: item.metadata as Prisma.InputJsonValue | undefined })) },
    },
    include: { evidence: true, suggestions: true },
  });
  return {
    leadId, organizationId, score: { total: snapshot.totalScore, max: 100, configVersion: scoring.configVersion, generatedAt: snapshot.generatedAt },
    dimensions: [
      { key: "fit", label: "ICP fit", score: scoring.fit.score, maxScore: 100, evidence: snapshot.evidence.filter((item) => item.factorKey.startsWith("fit.")).map((item) => ({ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> })) },
      { key: "engagement", label: "Engagement", score: scoring.engagement.score, evidence: snapshot.evidence.filter((item) => item.factorKey.startsWith("engagement.")).map((item) => ({ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> })) },
      { key: "intent", label: "Intent", score: scoring.intent.score, maxScore: 100, evidence: snapshot.evidence.filter((item) => item.factorKey === "intent").map((item) => ({ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> })) },
      { key: "momentum", label: "Momentum", score: scoring.momentum.change, evidence: snapshot.evidence.filter((item) => item.factorKey === "momentum").map((item) => ({ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> })) },
      { key: "risk", label: "Risk", score: scoring.risk.score, maxScore: 100, evidence: snapshot.evidence.filter((item) => item.factorKey === "risk").map((item) => ({ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> })) },
    ],
    nextBestActions: snapshot.suggestions.map((item) => ({ action: item.action, rationale: item.rationale, priority: item.priority, metadata: item.metadata as Record<string, unknown> | undefined })),
  };
}

/** Synchronous API path: uses deterministic suggestions; worker path invokes the AI adapter. */
export async function createLeadIntelligenceSnapshot(organizationId: string, leadId: string): Promise<LeadIntelligenceResponseDTO> {
  const scoring = await scoreLeadIntelligence(organizationId, leadId);
  return saveLeadIntelligenceSnapshot(organizationId, leadId, scoring, [{ action: "Review lead", rationale: "Snapshot generated on demand.", priority: 50 }]);
}

/** Reads the last valid worker-produced snapshot; it never recalculates or overwrites state. */
export async function getLatestLeadIntelligenceSnapshot(organizationId: string, leadId: string): Promise<LeadIntelligenceResponseDTO> {
  const snapshot = await prisma.leadScoreSnapshot.findFirst({
    where: { organizationId, leadId }, orderBy: { generatedAt: "desc" },
    include: { config: { select: { version: true } }, evidence: true, suggestions: true },
  });
  if (!snapshot) throw new Error("Lead intelligence snapshot not found");
  const dimensions = ["fit", "engagement", "intent", "momentum", "risk"].map((key) => {
    const evidence = snapshot.evidence.filter((item) => item.factorKey === key || item.factorKey.startsWith(`${key}.`));
    return {
      key, label: key === "fit" ? "ICP fit" : key[0].toUpperCase() + key.slice(1),
      score: evidence.reduce((sum, item) => sum + item.contribution, 0),
      maxScore: key === "fit" || key === "intent" || key === "risk" ? 100 : undefined,
      evidence: evidence.map((item) => ({ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> })),
    };
  });
  return {
    leadId, organizationId,
    score: { total: snapshot.totalScore, max: snapshot.maxScore ?? undefined, configVersion: snapshot.config.version, generatedAt: snapshot.generatedAt },
    dimensions,
    nextBestActions: snapshot.suggestions.map((item) => ({ action: item.action, rationale: item.rationale, priority: item.priority, metadata: item.metadata as Record<string, unknown> | undefined })),
  };
}
