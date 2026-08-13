import { Prisma } from "@prisma/client";
import { LeadIntelligenceResponseDTO } from "../contracts/leadSignal.contract";
import { prisma } from "../lib/prisma";
import { AiLeadSuggestion } from "./ai/leadIntelligenceAdapter.service";
import { scoreLeadEngagement, EngagementScore } from "./engagementScore.service";
import { IcpCriteria, FitScore, scoreLeadFit } from "./fitScore.service";
import { getActiveConfig } from "./leadScoreConfig.service";

export type LeadIntelligenceScoring = { leadName: string; configId: string; configVersion: number; fit: FitScore; engagement: EngagementScore; total: number };

export async function scoreLeadIntelligence(organizationId: string, leadId: string, cadence = process.env.LEAD_ENGAGEMENT_CADENCE ?? "weekly"): Promise<LeadIntelligenceScoring> {
  const config = await getActiveConfig(organizationId);
  const lead = await prisma.lead.findFirst({ where: { id: leadId, organizationId }, include: { activities: { orderBy: { createdAt: "desc" }, take: 500 } } });
  if (!lead) throw new Error("Lead not found");
  const fit = scoreLeadFit(lead, (config.icpCriteria as IcpCriteria | null) ?? {});
  const engagement = scoreLeadEngagement(
    lead.activities,
    cadence,
    (config.cadenceLambdas as Record<string, number> | null) ?? {},
    (config.engagementWeights as Record<string, number> | null) ?? {},
  );
  // Engagement is bounded only when blended; its raw score remains available in evidence.
  const total = Math.round((fit.score * 0.7 + Math.min(100, engagement.score) * 0.3) * 100) / 100;
  return { leadName: lead.name, configId: config.id, configVersion: config.version, fit, engagement, total };
}

export async function saveLeadIntelligenceSnapshot(organizationId: string, leadId: string, scoring: LeadIntelligenceScoring, aiSuggestions: AiLeadSuggestion[], signalId?: string): Promise<LeadIntelligenceResponseDTO> {
  const evidence = [
    ...scoring.fit.factors.map((factor) => ({ factorKey: `fit.${factor.factor}`, contribution: factor.contribution, evidence: factor })),
    ...scoring.engagement.contributions.map((item) => ({ factorKey: `engagement.${item.type}`, contribution: item.contribution, evidence: { ...item, lambda: scoring.engagement.lambda } })),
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
  const dimensions = ["fit", "engagement"].map((key) => {
    const evidence = snapshot.evidence.filter((item) => item.factorKey.startsWith(`${key}.`));
    return {
      key, label: key === "fit" ? "ICP fit" : "Engagement",
      score: evidence.reduce((sum, item) => sum + item.contribution, 0),
      maxScore: key === "fit" ? 100 : undefined,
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
