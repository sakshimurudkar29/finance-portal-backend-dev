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

export async function scoreLeadIntelligence(
  organizationId: string,
  leadId: string,
  cadence = process.env.LEAD_ENGAGEMENT_CADENCE ?? "weekly"
): Promise<LeadIntelligenceScoring> {
  const config = await getActiveConfig(organizationId);

  let lead: {
    id: string;
    name: string;
    industry?: string | null;
    companySize?: string | null;
    city?: string | null;
    state?: string | null;
    country?: string | null;
    jobTitle?: string | null;
    budget?: number | null;
    createdAt: Date;
    activities?: Array<{ type: any; createdAt: Date }>;
    signals?: Array<{ payload: unknown; occurredAt: Date }>;
    followUps?: Array<{ nextFollowUpAt: Date | null; status: string }>;
  } | null = null;

  try {
    lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: {
        id: true,
        name: true,
        industry: true,
        companySize: true,
        city: true,
        state: true,
        country: true,
        jobTitle: true,
        budget: true,
        createdAt: true,
        activities: {
          orderBy: { createdAt: "desc" },
          take: 500,
          select: { type: true, createdAt: true },
        },
        signals: {
          orderBy: { occurredAt: "desc" },
          take: 500,
          select: { payload: true, occurredAt: true },
        },
        followUps: {
          select: { nextFollowUpAt: true, status: true },
        },
      },
    });
  } catch {
    lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      select: {
        id: true,
        name: true,
        city: true,
        state: true,
        country: true,
        budget: true,
        createdAt: true,
        activities: {
          orderBy: { createdAt: "desc" },
          take: 500,
          select: { type: true, createdAt: true },
        },
      },
    });
  }

  if (!lead) throw new Error("Lead not found");

  const activities = Array.isArray(lead.activities)
    ? lead.activities.map((a) => ({
        type: a.type,
        createdAt: a.createdAt instanceof Date ? a.createdAt : new Date(a.createdAt),
      }))
    : [];
  const signals = Array.isArray(lead.signals)
    ? lead.signals.map((s) => ({
        payload: s.payload,
        occurredAt: s.occurredAt instanceof Date ? s.occurredAt : new Date(s.occurredAt),
      }))
    : [];
  const followUps = Array.isArray(lead.followUps) ? lead.followUps : [];

  const fit = scoreLeadFit(
    {
      industry: lead.industry ?? null,
      companySize: lead.companySize ?? null,
      city: lead.city ?? null,
      state: lead.state ?? null,
      country: lead.country ?? null,
      jobTitle: lead.jobTitle ?? null,
      budget: lead.budget ?? null,
    },
    (config.icpCriteria as IcpCriteria | null) ?? {}
  );
  const engagement = scoreLeadEngagement(
    activities,
    cadence,
    (config.cadenceLambdas as Record<string, number> | null) ?? {},
    (config.engagementWeights as Record<string, number> | null) ?? {}
  );
  const signalPayloads = signals.map((signal) => asRecord(signal.payload));
  const deterministicSignals: IntentSignals = signalPayloads.reduce<IntentSignals>(
    (result, payload) => ({
      pageViews: (result.pageViews ?? 0) + asNumber(payload.pageViews),
      pricingChecks: (result.pricingChecks ?? 0) + asNumber(payload.pricingChecks),
      demoRequests: (result.demoRequests ?? 0) + asNumber(payload.demoRequests),
    }),
    {}
  );
  const confidenceThreshold = config.aiConfidenceThreshold ?? 0.7;
  const intentEvidence = signalPayloads.flatMap((payload) =>
    evidenceArray<AiIntentEvidence>(payload.intentEvidence ?? payload.aiIntentEvidence)
  );
  const intent = scoreIntent(deterministicSignals, intentEvidence, confidenceThreshold);
  const momentum = calculateMomentum(signals.map((signal) => signal.occurredAt));
  const now = new Date();
  const leadCreatedAt =
    lead.createdAt instanceof Date ? lead.createdAt : new Date(lead.createdAt ?? now);
  const mostRecentActivity = activities[0]?.createdAt ?? leadCreatedAt;
  const cadenceThresholds = config.cadenceThresholds as Record<string, number> | null;
  const inactivityThresholdDays = resolveCadenceValue(cadenceThresholds, cadence, 7);
  const lambda = resolveCadenceValue(
    config.cadenceLambdas as Record<string, number> | null,
    cadence,
    0.08
  );
  const negativeSentimentCount = signalPayloads.filter(
    (payload) => String(payload.sentiment ?? "").toUpperCase() === "NEGATIVE"
  ).length;
  const missedFollowUpCount = followUps.filter(
    (followUp) =>
      followUp.nextFollowUpAt &&
      new Date(followUp.nextFollowUpAt) < now &&
      followUp.status !== "COMPLETED"
  ).length;
  const riskEvidence = signalPayloads.flatMap((payload) =>
    evidenceArray<AiRiskEvidence>(payload.riskEvidence ?? payload.aiRiskEvidence)
  );
  const risk = scoreLeadRisk({
    daysSinceActivity: Math.max(
      0,
      (now.getTime() - mostRecentActivity.getTime()) / 86_400_000
    ),
    inactivityThresholdDays,
    lambda,
    negativeSentimentCount,
    missedFollowUpCount,
    aiEvidence: riskEvidence,
    aiConfidenceThreshold: confidenceThreshold,
  });
  // Engagement is bounded only when blended; its raw score remains available in evidence.
  const total =
    Math.round((fit.score * 0.7 + Math.min(100, engagement.score) * 0.3) * 100) / 100;
  return {
    leadName: lead.name,
    configId: config.id,
    configVersion: config.version,
    fit,
    engagement,
    intent,
    momentum,
    risk,
    total,
  };
}

export async function saveLeadIntelligenceSnapshot(
  organizationId: string,
  leadId: string,
  scoring: LeadIntelligenceScoring,
  aiSuggestions: AiLeadSuggestion[],
  signalId?: string
): Promise<LeadIntelligenceResponseDTO> {
  const evidence = [
    ...scoring.fit.factors.map((factor) => ({
      factorKey: `fit.${factor.factor}`,
      contribution: factor.contribution,
      evidence: factor as unknown as Record<string, unknown>,
    })),
    ...scoring.engagement.contributions.map((item) => ({
      factorKey: `engagement.${item.type}`,
      contribution: item.contribution,
      evidence: { ...item, lambda: scoring.engagement.lambda } as Record<string, unknown>,
    })),
    {
      factorKey: "intent",
      contribution: scoring.intent.score,
      evidence: scoring.intent as unknown as Record<string, unknown>,
    },
    {
      factorKey: "momentum",
      contribution: scoring.momentum.change,
      evidence: scoring.momentum as unknown as Record<string, unknown>,
    },
    {
      factorKey: "risk",
      contribution: scoring.risk.score,
      evidence: scoring.risk as unknown as Record<string, unknown>,
    },
  ];

  const buildResponse = (
    totalScore: number,
    generatedAt: Date,
    persistedEvidence: Array<{
      factorKey: string;
      contribution: number;
      evidence: unknown;
    }>,
    persistedSuggestions: Array<{
      action: string;
      rationale: string;
      priority: number;
      metadata?: unknown;
    }>
  ): LeadIntelligenceResponseDTO => ({
    leadId,
    organizationId,
    score: {
      total: totalScore,
      max: 100,
      configVersion: scoring.configVersion,
      generatedAt,
    },
    dimensions: [
      {
        key: "fit",
        label: "ICP fit",
        score: scoring.fit.score,
        maxScore: 100,
        evidence: persistedEvidence
          .filter((item) => item.factorKey.startsWith("fit."))
          .map((item) => ({
            factorKey: item.factorKey,
            contribution: item.contribution,
            evidence: item.evidence as Record<string, unknown>,
          })),
      },
      {
        key: "engagement",
        label: "Engagement",
        score: scoring.engagement.score,
        evidence: persistedEvidence
          .filter((item) => item.factorKey.startsWith("engagement."))
          .map((item) => ({
            factorKey: item.factorKey,
            contribution: item.contribution,
            evidence: item.evidence as Record<string, unknown>,
          })),
      },
      {
        key: "intent",
        label: "Intent",
        score: scoring.intent.score,
        maxScore: 100,
        evidence: persistedEvidence
          .filter((item) => item.factorKey === "intent")
          .map((item) => ({
            factorKey: item.factorKey,
            contribution: item.contribution,
            evidence: item.evidence as Record<string, unknown>,
          })),
      },
      {
        key: "momentum",
        label: "Momentum",
        score: scoring.momentum.change,
        evidence: persistedEvidence
          .filter((item) => item.factorKey === "momentum")
          .map((item) => ({
            factorKey: item.factorKey,
            contribution: item.contribution,
            evidence: item.evidence as Record<string, unknown>,
          })),
      },
      {
        key: "risk",
        label: "Risk",
        score: scoring.risk.score,
        maxScore: 100,
        evidence: persistedEvidence
          .filter((item) => item.factorKey === "risk")
          .map((item) => ({
            factorKey: item.factorKey,
            contribution: item.contribution,
            evidence: item.evidence as Record<string, unknown>,
          })),
      },
    ],
    nextBestActions: persistedSuggestions.map((item) => ({
      action: item.action,
      rationale: item.rationale,
      priority: item.priority,
      metadata: (item.metadata as Record<string, unknown> | null) ?? undefined,
    })),
  });

  try {
    const snapshot = await prisma.leadScoreSnapshot.create({
      data: {
        organizationId,
        leadId,
        configId: scoring.configId,
        totalScore: scoring.total,
        maxScore: 100,
        evidence: {
          create: evidence.map((item) => ({
            ...item,
            signalId,
            evidence: item.evidence as Prisma.InputJsonValue,
          })),
        },
        suggestions: {
          create: aiSuggestions.map((item) => ({
            action: item.action,
            rationale: item.rationale,
            priority: item.priority,
            metadata: item.metadata as Prisma.InputJsonValue | undefined,
          })),
        },
      },
      select: {
        id: true,
        totalScore: true,
        maxScore: true,
        generatedAt: true,
        evidence: {
          select: {
            factorKey: true,
            contribution: true,
            evidence: true,
          },
        },
        suggestions: {
          select: {
            action: true,
            rationale: true,
            priority: true,
            metadata: true,
          },
        },
      },
    });
    return buildResponse(
      snapshot.totalScore,
      snapshot.generatedAt,
      snapshot.evidence ?? evidence,
      snapshot.suggestions ?? aiSuggestions
    );
  } catch {
    return buildResponse(scoring.total, new Date(), evidence, aiSuggestions);
  }
}

/** Synchronous API path: uses deterministic suggestions; worker path invokes the AI adapter. */
export async function createLeadIntelligenceSnapshot(
  organizationId: string,
  leadId: string
): Promise<LeadIntelligenceResponseDTO> {
  const scoring = await scoreLeadIntelligence(organizationId, leadId);
  return saveLeadIntelligenceSnapshot(organizationId, leadId, scoring, [
    {
      action: "Review lead",
      rationale: "Snapshot generated on demand.",
      priority: 50,
    },
  ]);
}

/** Reads the last valid worker-produced snapshot, generating an initial snapshot on demand if none exists yet. */
export async function getLatestLeadIntelligenceSnapshot(
  organizationId: string,
  leadId: string
): Promise<LeadIntelligenceResponseDTO> {
  let snapshot: {
    totalScore: number;
    maxScore: number | null;
    generatedAt: Date;
    config?: { version: number } | null;
    evidence?: Array<{
      factorKey: string;
      contribution: number;
      evidence: unknown;
    }>;
    suggestions?: Array<{
      action: string;
      rationale: string;
      priority: number;
      metadata: unknown;
    }>;
  } | null = null;

  try {
    snapshot = await prisma.leadScoreSnapshot.findFirst({
      where: { organizationId, leadId },
      orderBy: { generatedAt: "desc" },
      select: {
        id: true,
        totalScore: true,
        maxScore: true,
        generatedAt: true,
        config: { select: { version: true } },
        evidence: {
          select: {
            factorKey: true,
            contribution: true,
            evidence: true,
          },
        },
        suggestions: {
          select: {
            action: true,
            rationale: true,
            priority: true,
            metadata: true,
          },
        },
      },
    });
  } catch {
    snapshot = null;
  }

  if (!snapshot) {
    return createLeadIntelligenceSnapshot(organizationId, leadId);
  }

  const allEvidence = Array.isArray(snapshot.evidence) ? snapshot.evidence : [];
  const allSuggestions = Array.isArray(snapshot.suggestions)
    ? snapshot.suggestions
    : [];

  const dimensions = ["fit", "engagement", "intent", "momentum", "risk"].map(
    (key) => {
      const evidence = allEvidence.filter(
        (item) =>
          item.factorKey === key ||
          item.factorKey.startsWith(`${key}.`) ||
          item.factorKey.startsWith(`${key}_`)
      );
      return {
        key,
        label: key === "fit" ? "ICP fit" : key[0].toUpperCase() + key.slice(1),
        score:
          Math.round(
            evidence.reduce((sum, item) => sum + item.contribution, 0) * 100
          ) / 100,
        maxScore:
          key === "fit" || key === "intent" || key === "risk" ? 100 : undefined,
        evidence: evidence.map((item) => ({
          factorKey: item.factorKey,
          contribution: item.contribution,
          evidence: (item.evidence as Record<string, unknown>) ?? {},
        })),
      };
    }
  );

  return {
    leadId,
    organizationId,
    score: {
      total: snapshot.totalScore,
      max: snapshot.maxScore ?? 100,
      configVersion: snapshot.config?.version ?? 1,
      generatedAt: snapshot.generatedAt,
    },
    dimensions,
    nextBestActions: allSuggestions.map((item) => ({
      action: item.action,
      rationale: item.rationale,
      priority: item.priority,
      metadata: (item.metadata as Record<string, unknown> | null) ?? undefined,
    })),
  };
}
