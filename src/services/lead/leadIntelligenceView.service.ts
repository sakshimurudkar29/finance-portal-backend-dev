import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import {
  LeadIntelligenceDTO,
  LeadFitDTO,
  LeadIntentDTO,
  LeadEngagementDTO,
  CustomerAffinityDTO,
} from "../../contracts/leadQualification.contract";
import { leadQualificationService, LeadQualificationService } from "./leadQualification.service";
import { leadEnrichmentService, LeadEnrichmentService } from "./leadEnrichment.service";

export class LeadIntelligenceViewService {
  constructor(
    private readonly db = defaultPrisma,
    private readonly qualificationService: LeadQualificationService = leadQualificationService,
    private readonly enrichmentService: LeadEnrichmentService = leadEnrichmentService
  ) {}

  /**
   * Retrieves the comprehensive Lead Intelligence snapshot including qualification,
   * fit, intent, engagement, enrichment freshness, customer affinity, and full explainability evidence.
   */
  async getLeadIntelligence(
    organizationId: string,
    leadId: string,
    recalculate = false,
    userId?: string
  ): Promise<LeadIntelligenceDTO> {
    if (!organizationId) {
      throw AppError.badRequest("Organization ID is required.");
    }

    const lead = await this.db.lead.findFirst({
      where: { id: leadId, organizationId },
    });

    if (!lead) {
      throw AppError.notFound("Lead not found in this organization.", ErrorCode.NOT_FOUND);
    }

    // 1. Get or compute qualification
    let qualification = await this.qualificationService.getLatestQualification(organizationId, leadId);
    if (!qualification || recalculate) {
      qualification = await this.qualificationService.qualifyLead(organizationId, leadId, {}, userId);
    }

    // 2. Get Enrichment Status & Fields
    const enrichmentStatus = await this.enrichmentService.getLeadEnrichmentStatus(organizationId, leadId);

    // 3. Extract Sub-dimensions from qualification
    const fitFactors = qualification.factors.filter((f) => f.factorId.startsWith("fit."));
    const fit: LeadFitDTO = {
      score: qualification.fitScore,
      level: qualification.fitScore >= 70 ? "HIGH" : qualification.fitScore >= 40 ? "MEDIUM" : "LOW",
      factors: fitFactors,
      reasons: fitFactors.map((f) => f.explanation),
    };

    const intentEvidence = qualification.evidence.filter((e) => e.type === "ACTIVITY" || e.type === "SIGNAL");
    const intent: LeadIntentDTO = {
      level: qualification.intentLevel,
      score: qualification.intentScore,
      confidence: qualification.confidence,
      reasons: qualification.reasons.filter((r) => r.toLowerCase().includes("intent") || r.toLowerCase().includes("request") || r.toLowerCase().includes("channel")),
      evidence: intentEvidence,
    };

    const engagement: LeadEngagementDTO = {
      score: qualification.engagementScore,
      activityCount: fitFactors.length, // baseline
      lastActivityAt: qualification.calculatedAt,
      reasons: qualification.reasons.filter((r) => r.toLowerCase().includes("activity") || r.toLowerCase().includes("engagement")),
    };

    // 4. Extract Customer Affinity
    const affinityFactor = qualification.factors.find((f) => f.factorId === "affinity.customer");
    const customerAffinity: CustomerAffinityDTO | null = affinityFactor?.rawValue
      ? (affinityFactor.rawValue as CustomerAffinityDTO)
      : null;

    return {
      leadId,
      organizationId,
      qualification,
      intent,
      fit,
      engagement,
      confidence: qualification.confidence,
      factors: qualification.factors,
      reasons: qualification.reasons,
      evidence: qualification.evidence,
      modelVersion: qualification.modelVersion,
      calculatedAt: qualification.calculatedAt,
      enrichment: enrichmentStatus.fields,
      customerAffinity,
    };
  }
}

export const leadIntelligenceViewService = new LeadIntelligenceViewService();
