import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { AuditEventService } from "../auditEvent.service";
import { DealHealthScoreEngineService } from "./dealHealthScoreEngine.service";
import { DealRiskEngineService } from "./dealRiskEngine.service";
import { DealDataForAnalysis, DetectorConfig } from "./detectors/types";
import { QueryRisksInput, UpdateDetectorConfigInput } from "../../validators/dealHealth.validator";

export const KNOWN_DETECTORS = [
  "INACTIVITY",
  "MISSING_DECISION_MAKER",
  "WEAK_ENGAGEMENT",
  "PRICING_ISSUE",
  "COMPETITOR_INVOLVEMENT",
  "LEGAL_PROCUREMENT_DELAY",
];

export class DealHealthService {
  /**
   * Fetch complete deal data needed for analysis with strict organization scoping
   */
  public static async fetchDealDataForAnalysis(
    organizationId: string,
    dealId: string
  ): Promise<DealDataForAnalysis> {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, organizationId },
      include: {
        contact: {
          select: {
            id: true,
            name: true,
            position: true,
            email: true,
            notes: true,
          },
        },
        activities: {
          select: {
            id: true,
            type: true,
            message: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
        dealNotes: {
          select: {
            id: true,
            note: true,
            createdAt: true,
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        },
        meetings: {
          select: {
            id: true,
            title: true,
            startTime: true,
            endTime: true,
          },
          take: 50,
        },
        emails: {
          select: {
            id: true,
            subject: true,
            createdAt: true,
          },
          take: 50,
        },
        Task: {
          select: {
            id: true,
            title: true,
            description: true,
            status: true,
            dueDate: true,
            priority: true,
          },
          take: 50,
        },
        invoices: {
          select: {
            id: true,
            status: true,
            dueDate: true,
            items: {
              select: {
                price: true,
                quantity: true,
              },
            },
          },
          take: 50,
        },
      },
    });

    if (!deal) {
      throw AppError.notFound(`Deal '${dealId}' not found or belongs to another organization`);
    }

    return deal as unknown as DealDataForAnalysis;
  }

  /**
   * Recalculate health and risks for a deal
   */
  public static async recalculateDealHealth(
    organizationId: string,
    dealId: string,
    userId?: string,
    asOfDate: Date = new Date()
  ) {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    // 1. Fetch deal data
    const dealData = await this.fetchDealDataForAnalysis(organizationId, dealId);

    // 2. Load detector configs
    const configs = await DealRiskEngineService.loadDetectorConfigs(organizationId);

    // 3. Evaluate risks
    const riskEval = DealRiskEngineService.evaluateDeal(dealData, configs, asOfDate);

    // 4. Sync persistent risks in DB
    await DealRiskEngineService.syncDealRisks(
      organizationId,
      dealId,
      riskEval.detectedRisks,
      asOfDate
    );

    // 5. Calculate deterministic health score
    const healthCalc = DealHealthScoreEngineService.calculate(
      dealData,
      riskEval.detectedRisks,
      asOfDate
    );

    // 6. Upsert DealHealth record
    const dealHealth = await prisma.dealHealth.upsert({
      where: { dealId },
      update: {
        score: healthCalc.score,
        status: healthCalc.status,
        factorScores: healthCalc.factorScores as any,
        factors: healthCalc.factors,
        modelVersion: healthCalc.modelVersion,
        calculatedAt: healthCalc.calculatedAt,
      },
      create: {
        dealId,
        organizationId,
        score: healthCalc.score,
        status: healthCalc.status,
        factorScores: healthCalc.factorScores as any,
        factors: healthCalc.factors,
        modelVersion: healthCalc.modelVersion,
        calculatedAt: healthCalc.calculatedAt,
      },
    });

    // 7. Audit the recalculation
    await AuditEventService.record({
      organizationId,
      userId,
      action: "DEAL_HEALTH_RECALCULATED",
      entityType: "Deal",
      entityId: dealId,
      details: {
        score: healthCalc.score,
        status: healthCalc.status,
        activeRisksCount: riskEval.detectedRisks.length,
      },
    });

    return {
      health: dealHealth,
      detectedRisks: riskEval.detectedRisks,
      allResults: riskEval.allResults,
    };
  }

  /**
   * Get deal health, triggering recalculation if not yet evaluated
   */
  public static async getDealHealth(organizationId: string, dealId: string) {
    // 1. Verify deal belongs to the organization
    await this.fetchDealDataForAnalysis(organizationId, dealId);

    const existing = await prisma.dealHealth.findFirst({
      where: { dealId, organizationId },
    });

    if (existing) {
      const activeRisks = await prisma.dealRisk.findMany({
        where: { dealId, organizationId, isActive: true },
        orderBy: { detectedAt: "desc" },
      });
      return {
        ...existing,
        activeRisks,
      };
    }

    // Auto-calculate if not present
    const result = await this.recalculateDealHealth(organizationId, dealId);
    return {
      ...result.health,
      activeRisks: result.detectedRisks,
    };
  }

  /**
   * List deal risks with filters and pagination
   */
  public static async listDealRisks(organizationId: string, query: QueryRisksInput) {
    const where: any = { organizationId };

    if (query.dealId) {
      where.dealId = query.dealId;
    }
    if (query.riskType) {
      where.riskType = query.riskType;
    }
    if (query.severity) {
      where.severity = query.severity;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }
    if (query.from || query.to) {
      where.detectedAt = {};
      if (query.from) where.detectedAt.gte = new Date(query.from);
      if (query.to) where.detectedAt.lte = new Date(query.to);
    }

    const page = query.page || 1;
    const limit = Math.min(query.limit || 50, 100);
    const skip = (page - 1) * limit;

    const [total, records] = await Promise.all([
      prisma.dealRisk.count({ where }),
      prisma.dealRisk.findMany({
        where,
        skip,
        take: limit,
        orderBy: { detectedAt: "desc" },
      }),
    ]);

    return {
      data: records.map((r) => this.sanitizeRiskRecord(r)),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Sanitizes deal risk record to ensure evidence has human-readable summary
   * and removes internal detectorVersion and metadata for customer-facing views.
   */
  public static sanitizeRiskRecord(risk: any, includeTechnical = false) {
    if (!risk) return risk;

    let evidence = risk.evidence;
    if (evidence && typeof evidence === "object" && !Array.isArray(evidence)) {
      if (!evidence.summary && risk.reason) {
        evidence = {
          summary: risk.reason,
          ...evidence,
        };
      }
    } else if (!evidence && risk.reason) {
      evidence = { summary: risk.reason };
    }

    if (includeTechnical) {
      return {
        ...risk,
        evidence,
      };
    }

    const { detectorVersion, metadata, ...customerFacing } = risk;
    return {
      ...customerFacing,
      evidence,
    };
  }

  /**
   * Get single risk details with structured evidence
   */
  public static async getRiskById(organizationId: string, riskId: string) {
    const risk = await prisma.dealRisk.findFirst({
      where: { id: riskId, organizationId },
    });

    if (!risk) {
      throw AppError.notFound(`Deal risk '${riskId}' not found or belongs to another organization`);
    }

    return this.sanitizeRiskRecord(risk);
  }

  /**
   * Resolve a risk manually
   */
  public static async resolveRisk(
    organizationId: string,
    riskId: string,
    userId: string,
    notes?: string | null
  ) {
    const risk = await this.getRiskById(organizationId, riskId);

    const updated = await prisma.dealRisk.update({
      where: { id: risk.id },
      data: {
        isActive: false,
        resolvedAt: new Date(),
        resolvedBy: userId,
        resolutionNotes: notes ?? "Resolved by user",
      },
    });

    // Recalculate health to update score
    await this.recalculateDealHealth(organizationId, risk.dealId, userId);

    await AuditEventService.record({
      organizationId,
      userId,
      action: "DEAL_RISK_RESOLVED",
      entityType: "DealRisk",
      entityId: riskId,
      details: {
        dealId: risk.dealId,
        riskType: risk.riskType,
        notes,
      },
    });

    return updated;
  }

  /**
   * Get all detector configurations for the organization
   */
  public static async getDetectorConfigs(organizationId: string) {
    const stored = await prisma.dealRiskDetectorConfig.findMany({
      where: { organizationId },
    });

    const storedMap = new Map(stored.map((c) => [c.detector.toUpperCase(), c]));

    // Return complete list including defaults
    return KNOWN_DETECTORS.map((detector) => {
      const existing = storedMap.get(detector);
      if (existing) {
        return {
          id: existing.id,
          detector: existing.detector,
          isEnabled: existing.isEnabled,
          severity: existing.severity,
          parameters: existing.parameters,
          updatedAt: existing.updatedAt,
        };
      }
      return {
        id: null,
        detector,
        isEnabled: true,
        severity: "MEDIUM",
        parameters: {},
        updatedAt: null,
      };
    });
  }

  /**
   * Update or create a detector configuration (Audited)
   */
  public static async updateDetectorConfig(
    organizationId: string,
    detector: string,
    input: UpdateDetectorConfigInput,
    userId?: string
  ) {
    const normalizedDetector = detector.toUpperCase();
    if (!KNOWN_DETECTORS.includes(normalizedDetector)) {
      throw AppError.badRequest(
        `Invalid detector '${detector}'. Allowed detectors: ${KNOWN_DETECTORS.join(", ")}`
      );
    }

    const existing = await prisma.dealRiskDetectorConfig.findUnique({
      where: {
        organizationId_detector: {
          organizationId,
          detector: normalizedDetector,
        },
      },
    });

    const updateData: any = {};
    if (input.isEnabled !== undefined) updateData.isEnabled = input.isEnabled;
    if (input.severity !== undefined) updateData.severity = input.severity;
    if (input.parameters !== undefined) updateData.parameters = input.parameters;

    const saved = await prisma.dealRiskDetectorConfig.upsert({
      where: {
        organizationId_detector: {
          organizationId,
          detector: normalizedDetector,
        },
      },
      update: updateData,
      create: {
        organizationId,
        detector: normalizedDetector,
        isEnabled: input.isEnabled ?? true,
        severity: input.severity ?? "MEDIUM",
        parameters: input.parameters ?? {},
      },
    });

    await AuditEventService.record({
      organizationId,
      userId,
      action: "DEAL_RISK_DETECTOR_CONFIG_UPDATED",
      entityType: "DealRiskDetectorConfig",
      entityId: saved.id,
      details: {
        detector: normalizedDetector,
        changes: input,
      },
    });

    return saved;
  }
}

