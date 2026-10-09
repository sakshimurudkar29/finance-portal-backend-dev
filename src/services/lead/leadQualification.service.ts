import { LeadActivityType, Prisma } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import { logger } from "../../shared/logger";
import {
  EvidenceReferenceDTO,
  FactorEvaluationDTO,
  LeadFitDTO,
  LeadIntentDTO,
  LeadEngagementDTO,
  CustomerAffinityDTO,
  LeadQualificationResultDTO,
  LeadQualificationStatus,
  IntentLevel,
} from "../../contracts/leadQualification.contract";
import { scoreLeadFit, IcpCriteria } from "../fitScore.service";
import { scoreLeadEngagement } from "../engagementScore.service";
import { scoreIntent, AiIntentEvidence, IntentSignals } from "../intentScore.service";
import { getActiveConfig } from "../leadScoreConfig.service";
import { resolveCustomerIdentity } from "../customerResolutionService";
import { publishActivitySignal } from "../leadSignalEvent.service";

export interface QualifyLeadOptions {
  forceRecalculate?: boolean;
  cadence?: string;
  now?: Date;
}

export interface OverrideQualificationInput {
  status: LeadQualificationStatus;
  reason: string;
}

export class LeadQualificationService {
  constructor(private readonly db = defaultPrisma) {}

  /**
   * Deterministically qualifies a lead by evaluating fit, intent, engagement,
   * customer affinity, and source reliability with explainable factors and evidence.
   */
  async qualifyLead(
    organizationId: string,
    leadId: string,
    options: QualifyLeadOptions = {},
    userId?: string
  ): Promise<LeadQualificationResultDTO> {
    const now = options.now ?? new Date();

    if (!organizationId) {
      throw AppError.badRequest("Organization ID is required.");
    }

    // 1. Fetch Lead with activities, signals, follow-ups, and enrichment fields
    const lead = await this.db.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        activities: { orderBy: { createdAt: "desc" }, take: 100 },
        signals: { orderBy: { occurredAt: "desc" }, take: 100 },
        enrichmentFields: true,
        followUps: true,
        qualifications: { orderBy: { calculatedAt: "desc" }, take: 1 },
      },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found in this organization.", ErrorCode.NOT_FOUND);
    }

    // 2. Check for active manual override
    const latestQual = lead.qualifications[0];
    if (latestQual?.isManualOverride && !options.forceRecalculate) {
      logger.info({ leadId, organizationId }, "Preserving manual qualification override");
      return this.formatQualificationRecord(latestQual);
    }

    // 3. Load Org Scoring & ICP Configuration
    const orgConfig = await getActiveConfig(organizationId);

    // 4. Factor 1: ICP Fit (35% weight)
    const fitCriteria = (orgConfig.icpCriteria as IcpCriteria | null) ?? {};
    const fitResult = scoreLeadFit(lead, fitCriteria);

    const fitFactors: FactorEvaluationDTO[] = fitResult.factors.map((f) => ({
      factorId: `fit.${f.factor}`,
      name: `ICP Fit: ${f.factor.toUpperCase()}`,
      rawValue: (lead as any)[f.factor === "size" ? "companySize" : f.factor === "title" ? "jobTitle" : f.factor] ?? null,
      derivedScore: f.contribution,
      maxScore: f.maxContribution,
      weight: f.maxContribution,
      contribution: Math.round((f.contribution * 0.35) * 100) / 100,
      confidence: 0.9,
      explanation: f.explanation,
      evidenceRef: `lead.${lead.id}.${f.factor}`,
    }));

    // 5. Factor 2: Intent Signals (30% weight)
    const signalPayloads = lead.signals.map((s) => (s.payload && typeof s.payload === "object" ? (s.payload as Record<string, any>) : {}));
    
    // Check channel and source metadata from lead activity
    const creationActivity = lead.activities.find((a) => a.type === LeadActivityType.CREATED);
    const creationMeta = creationActivity?.metadata as Record<string, any> | null;
    const channel = creationMeta?.channel || lead.source || "";
    
    let baseDemoRequests = 0;
    let basePricingChecks = 0;
    let basePageViews = 0;

    // First-party channel intent boosts
    if (channel === "WHATSAPP") {
      basePricingChecks += 1;
    } else if (channel === "FORMS" || channel === "WEBSITE") {
      baseDemoRequests += 1;
    } else if (channel === "REFERRALS") {
      baseDemoRequests += 1;
      basePricingChecks += 1;
    }

    const deterministicSignals: IntentSignals = signalPayloads.reduce<IntentSignals>(
      (acc, p) => ({
        pageViews: (acc.pageViews ?? 0) + (typeof p.pageViews === "number" ? p.pageViews : 0),
        pricingChecks: (acc.pricingChecks ?? 0) + (typeof p.pricingChecks === "number" ? p.pricingChecks : 0),
        demoRequests: (acc.demoRequests ?? 0) + (typeof p.demoRequests === "number" ? p.demoRequests : 0),
      }),
      {
        pageViews: basePageViews,
        pricingChecks: basePricingChecks,
        demoRequests: baseDemoRequests,
      }
    );

    const aiEvidenceList = signalPayloads.flatMap((p) => {
      const arr = p.intentEvidence ?? p.aiIntentEvidence;
      return Array.isArray(arr) ? (arr as AiIntentEvidence[]) : [];
    });

    const confidenceThreshold = orgConfig.aiConfidenceThreshold ?? 0.7;
    const intentResult = scoreIntent(deterministicSignals, aiEvidenceList, confidenceThreshold);

    let intentLevel: IntentLevel = "LOW";
    if (intentResult.score >= 80) intentLevel = "VERY_HIGH";
    else if (intentResult.score >= 60) intentLevel = "HIGH";
    else if (intentResult.score >= 35) intentLevel = "MEDIUM";

    const intentEvidenceRefs: EvidenceReferenceDTO[] = [
      ...(creationActivity ? [{
        type: "ACTIVITY" as const,
        id: creationActivity.id,
        summary: `Inbound creation via channel ${channel}`,
        timestamp: creationActivity.createdAt,
      }] : []),
      ...lead.signals.slice(0, 3).map((s) => ({
        type: "SIGNAL" as const,
        id: s.id,
        summary: `Signal ${s.source}: ${s.eventType}`,
        timestamp: s.occurredAt,
      })),
    ];

    const intentFactor: FactorEvaluationDTO = {
      factorId: "intent.overall",
      name: "Inbound Buyer Intent",
      rawValue: { signals: deterministicSignals, aiCount: intentResult.acceptedAiEvidence.length },
      derivedScore: intentResult.score,
      maxScore: 100,
      weight: 30,
      contribution: Math.round((intentResult.score * 0.30) * 100) / 100,
      confidence: intentResult.acceptedAiEvidence.length > 0 ? 0.85 : 0.75,
      explanation: `Intent level is ${intentLevel} based on ${intentResult.reasons.join(", ") || "baseline activity"}.`,
      evidenceRef: creationActivity?.id || `lead.${lead.id}`,
    };

    // 6. Factor 3: Engagement Decay (20% weight)
    const cadence = options.cadence || process.env.LEAD_ENGAGEMENT_CADENCE || "weekly";
    const cadenceLambdas = (orgConfig.cadenceLambdas as Record<string, number> | null) ?? {};
    const engagementWeights = (orgConfig.engagementWeights as Record<string, number> | null) ?? {};

    const engagementResult = scoreLeadEngagement(
      lead.activities.map((a) => ({ type: a.type, createdAt: a.createdAt })),
      cadence,
      cadenceLambdas,
      engagementWeights,
      now
    );

    const boundedEngagementScore = Math.min(100, engagementResult.score * 10);
    const engagementFactor: FactorEvaluationDTO = {
      factorId: "engagement.activity",
      name: "Recent Activity & Engagement",
      rawValue: { activityCount: lead.activities.length, cadence },
      derivedScore: boundedEngagementScore,
      maxScore: 100,
      weight: 20,
      contribution: Math.round((boundedEngagementScore * 0.20) * 100) / 100,
      confidence: 0.9,
      explanation: `${lead.activities.length} logged activities evaluated with ${cadence} recency decay.`,
      evidenceRef: lead.activities[0]?.id || `lead.${lead.id}`,
    };

    // 7. Factor 4: Customer Core Affinity (15% weight)
    let customerAffinityScore = 0;
    let customerMatchRef: EvidenceReferenceDTO | null = null;
    let customerAffinitySummary: CustomerAffinityDTO | null = null;

    try {
      const resolution = await resolveCustomerIdentity(organizationId, {
        email: lead.email ?? undefined,
        phone: lead.phone ?? undefined,
        externalId: lead.externalId ?? undefined,
      });

      if (resolution.matched && resolution.customer) {
        customerAffinityScore = 100;
        customerMatchRef = {
          type: "CUSTOMER_MATCH",
          id: resolution.customer.id,
          summary: `Matched canonical Customer '${resolution.customer.name}' (${resolution.matchReasons.join(", ")})`,
          timestamp: resolution.customer.createdAt,
        };
        customerAffinitySummary = {
          matched: true,
          customerId: resolution.customer.id,
          customerName: resolution.customer.name,
          matchedBy: resolution.matchReasons.join(", "),
          confidence: resolution.identityConfidence,
        };
      } else {
        customerAffinitySummary = {
          matched: false,
          confidence: 0.5,
        };
      }
    } catch (affinityErr) {
      logger.warn({ err: affinityErr }, "Customer identity affinity check non-fatal error");
    }

    const affinityFactor: FactorEvaluationDTO = {
      factorId: "affinity.customer",
      name: "Existing Customer Affinity",
      rawValue: customerAffinitySummary,
      derivedScore: customerAffinityScore,
      maxScore: 100,
      weight: 15,
      contribution: Math.round((customerAffinityScore * 0.15) * 100) / 100,
      confidence: customerAffinitySummary?.confidence ?? 0.8,
      explanation: customerAffinityScore > 0
        ? `Lead corresponds to existing customer '${customerAffinitySummary?.customerName}'. High conversion affinity.`
        : "Lead does not match an existing customer (new relationship).",
      evidenceRef: customerMatchRef?.id || `lead.${lead.id}`,
    };

    // 8. Composite Overall Score
    const totalScore = Math.round(
      (fitFactors.reduce((s, f) => s + f.contribution, 0) +
        intentFactor.contribution +
        engagementFactor.contribution +
        affinityFactor.contribution) *
        100
    ) / 100;

    // 9. Deterministic Confidence Calculation
    // Scales honestly with data completeness, signal density, and provider confidence
    const filledLeadFields = [lead.email, lead.phone, lead.company, lead.industry, lead.jobTitle, lead.budget].filter(Boolean).length;
    const completenessRatio = filledLeadFields / 6.0;
    const signalDensityRatio = Math.min(1.0, (lead.activities.length + lead.signals.length) / 5.0);
    const enrichmentConfidence = lead.enrichmentFields.length > 0
      ? lead.enrichmentFields.reduce((s, f) => s + f.confidence, 0) / lead.enrichmentFields.length
      : 0.8;

    const boundedConfidence = Math.round(
      Math.min(1.0, Math.max(0.1, completenessRatio * 0.4 + signalDensityRatio * 0.3 + enrichmentConfidence * 0.3)) * 100
    ) / 100;

    // 10. Qualification Decision Logic
    const allReasons: string[] = [];
    let status: LeadQualificationStatus = "REVIEW_NEEDED";

    const consent = creationMeta?.consent;
    if (consent?.doNotContact === true) {
      status = "UNQUALIFIED";
      allReasons.push("Lead has opted out (doNotContact=true).");
    } else if (totalScore >= 60 && fitResult.score >= 40) {
      status = "QUALIFIED";
      allReasons.push(`High composite score (${totalScore}/100) and strong ICP fit (${fitResult.score}/100).`);
    } else if (totalScore < 30 && fitResult.score < 30) {
      status = "UNQUALIFIED";
      allReasons.push(`Low composite score (${totalScore}/100) and insufficient ICP fit.`);
    } else {
      status = "REVIEW_NEEDED";
      allReasons.push(`Score (${totalScore}/100) requires manual rep review.`);
    }

    if (intentLevel === "HIGH" || intentLevel === "VERY_HIGH") {
      allReasons.push(`Strong buyer intent detected (${intentLevel}).`);
    }
    if (customerAffinityScore > 0) {
      allReasons.push("Identified existing customer relationship.");
    }

    // 11. Compile All Evidence References
    const allEvidence: EvidenceReferenceDTO[] = [
      {
        type: "LEAD_FIELD",
        id: lead.id,
        summary: `Lead profile: ${lead.name}, ${lead.company || "No company"}, ${lead.jobTitle || "No title"}`,
        timestamp: lead.createdAt,
      },
      ...intentEvidenceRefs,
      ...(customerMatchRef ? [customerMatchRef] : []),
      ...lead.enrichmentFields.slice(0, 3).map((ef) => ({
        type: "ENRICHMENT" as const,
        id: ef.id,
        summary: `Enriched ${ef.fieldName}='${ef.fieldValue}' via ${ef.provider}`,
        timestamp: ef.fetchedAt,
      })),
    ];

    const allFactors: FactorEvaluationDTO[] = [
      ...fitFactors,
      intentFactor,
      engagementFactor,
      affinityFactor,
    ];

    // 12. Transactional Persistence
    const savedRecord = await this.db.$transaction(async (tx) => {
      const record = await tx.leadQualification.create({
        data: {
          organizationId,
          leadId,
          status,
          score: totalScore,
          fitScore: fitResult.score,
          intentScore: intentResult.score,
          engagementScore: boundedEngagementScore,
          confidence: boundedConfidence,
          intentLevel,
          factors: allFactors as unknown as Prisma.InputJsonValue,
          reasons: allReasons as unknown as Prisma.InputJsonValue,
          evidence: allEvidence as unknown as Prisma.InputJsonValue,
          isManualOverride: false,
          modelVersion: "1.0.0",
          calculatedAt: now,
        },
      });

      // Log LeadActivity
      const qualActivity = await tx.leadActivity.create({
        data: {
          leadId,
          type: LeadActivityType.STATUS_CHANGED,
          message: `Lead qualified as '${status}' (Score: ${totalScore}, Confidence: ${(boundedConfidence * 100).toFixed(0)}%).`,
          createdById: userId ?? null,
          metadata: {
            qualificationId: record.id,
            status,
            score: totalScore,
            fitScore: fitResult.score,
            intentScore: intentResult.score,
            intentLevel,
          } as Prisma.InputJsonValue,
        },
      });

      // Publish Outbox Signal
      await publishActivitySignal(tx, {
        organizationId,
        leadId,
        sourceId: qualActivity.id,
        occurredAt: qualActivity.createdAt,
        payload: {
          activityType: qualActivity.type,
          qualificationStatus: status,
          score: totalScore,
          intentLevel,
        },
      }).catch((sigErr) => {
        logger.warn({ err: sigErr }, "Non-fatal signal publish error during lead qualification");
      });

      return record;
    });

    return this.formatQualificationRecord(savedRecord);
  }

  /**
   * Applies a manual qualification override from an authorized user,
   * recording audit user, reason, and locking against automated overwrite.
   */
  async overrideQualification(
    organizationId: string,
    leadId: string,
    input: OverrideQualificationInput,
    userId: string
  ): Promise<LeadQualificationResultDTO> {
    const lead = await this.db.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        qualifications: { orderBy: { calculatedAt: "desc" }, take: 1 },
      },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found in this organization.");
    }

    const previous = lead.qualifications[0];
    const now = new Date();

    const record = await this.db.$transaction(async (tx) => {
      const created = await tx.leadQualification.create({
        data: {
          organizationId,
          leadId,
          status: input.status,
          score: previous?.score ?? 50,
          fitScore: previous?.fitScore ?? 50,
          intentScore: previous?.intentScore ?? 50,
          engagementScore: previous?.engagementScore ?? 50,
          confidence: 1.0,
          intentLevel: previous?.intentLevel ?? "MEDIUM",
          factors: (previous?.factors as Prisma.InputJsonValue) ?? [],
          reasons: [`Manual override by user: ${input.reason}`] as Prisma.InputJsonValue,
          evidence: [
            {
              type: "ACTIVITY",
              id: `override_${userId}_${now.getTime()}`,
              summary: `Manual override to ${input.status} by user: ${input.reason}`,
              timestamp: now.toISOString(),
            },
          ] as unknown as Prisma.InputJsonValue,
          isManualOverride: true,
          overriddenById: userId,
          overrideReason: input.reason,
          overriddenAt: now,
          modelVersion: "1.0.0-manual",
          calculatedAt: now,
        },
      });

      const qualActivity = await tx.leadActivity.create({
        data: {
          leadId,
          type: LeadActivityType.STATUS_CHANGED,
          message: `Manual qualification override to '${input.status}'. Reason: ${input.reason}`,
          createdById: userId,
          metadata: {
            qualificationId: created.id,
            status: input.status,
            reason: input.reason,
            isManualOverride: true,
          },
        },
      });

      // Publish Outbox Signal
      await publishActivitySignal(tx, {
        organizationId,
        leadId,
        sourceId: qualActivity.id,
        occurredAt: qualActivity.createdAt,
        payload: {
          activityType: qualActivity.type,
          qualificationStatus: input.status,
          isManualOverride: true,
          overrideReason: input.reason,
        },
      }).catch((sigErr) => {
        logger.warn({ err: sigErr }, "Non-fatal signal publish error during lead qualification override");
      });

      return created;
    });

    return this.formatQualificationRecord(record);
  }

  /**
   * Retrieves the latest qualification result for a lead.
   */
  async getLatestQualification(
    organizationId: string,
    leadId: string
  ): Promise<LeadQualificationResultDTO | null> {
    const record = await this.db.leadQualification.findFirst({
      where: { organizationId, leadId },
      orderBy: { calculatedAt: "desc" },
    });

    if (!record) return null;
    return this.formatQualificationRecord(record);
  }

  private formatQualificationRecord(record: any): LeadQualificationResultDTO {
    return {
      leadId: record.leadId,
      organizationId: record.organizationId,
      status: record.status as LeadQualificationStatus,
      score: record.score,
      fitScore: record.fitScore,
      intentScore: record.intentScore,
      engagementScore: record.engagementScore,
      confidence: record.confidence,
      intentLevel: record.intentLevel as IntentLevel,
      factors: Array.isArray(record.factors) ? record.factors : [],
      reasons: Array.isArray(record.reasons) ? record.reasons : [],
      evidence: Array.isArray(record.evidence) ? record.evidence : [],
      isManualOverride: record.isManualOverride,
      overriddenById: record.overriddenById,
      overrideReason: record.overrideReason,
      overriddenAt: record.overriddenAt ? new Date(record.overriddenAt).toISOString() : null,
      modelVersion: record.modelVersion,
      calculatedAt: record.calculatedAt instanceof Date ? record.calculatedAt.toISOString() : String(record.calculatedAt),
    };
  }
}

export const leadQualificationService = new LeadQualificationService();
