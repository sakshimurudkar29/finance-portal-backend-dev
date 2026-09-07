import { PrismaClient, Prisma, DealStage, InvoiceStatus } from "@prisma/client";
import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError, ErrorCode } from "../../shared/error";
import { computeDecay } from "../decay.service";
import {
  CustomerHealthScoreResult,
  CustomerEngagementScoreResult,
  ScoreFactorDetail,
  FactorEvidenceReference,
  ScoreTrend,
  HealthTier,
  CustomerScoringConfigDTO,
  UpdateCustomerScoringConfigInput,
  ScoreCalculationOptions,
  ChannelDecayContribution,
} from "../../types/customerScoring";

export const DEFAULT_MODEL_VERSION = "1.0.0";

export const DEFAULT_HEALTH_WEIGHTS: Record<string, number> = {
  RECENCY_DECAY: 0.25,
  ENGAGEMENT_BREADTH: 0.25,
  PIPELINE_HEALTH: 0.20,
  BILLING_HEALTH: 0.15,
  LIFECYCLE_CONSENT: 0.15,
};

export const DEFAULT_DECAY_LAMBDAS: Record<string, number> = {
  EMAIL: 0.05,
  CALL: 0.07,
  WHATSAPP: 0.08,
  MEETING: 0.04,
  TIMELINE: 0.06,
  NOTE: 0.05,
  TASK: 0.05,
  DEFAULT: 0.06,
};

export const DEFAULT_THRESHOLDS = {
  trendWindowDays: 30,
  trendDeltaThreshold: 3.0,
  tiers: {
    excellent: 80,
    good: 60,
    atRisk: 40,
  },
};

export class CustomerHealthService {
  constructor(private db: PrismaClient = defaultPrisma) {}

  /**
   * Retrieves or creates default scoring configuration for an organization.
   */
  async getScoringConfig(organizationId: string): Promise<CustomerScoringConfigDTO> {
    const config = await this.db.customerScoringConfig.findFirst({
      where: { organizationId, isActive: true },
      orderBy: { updatedAt: "desc" },
    });

    if (!config) {
      return {
        organizationId,
        modelVersion: DEFAULT_MODEL_VERSION,
        isActive: true,
        healthWeights: { ...DEFAULT_HEALTH_WEIGHTS },
        decayLambdas: { ...DEFAULT_DECAY_LAMBDAS },
        thresholds: { ...DEFAULT_THRESHOLDS },
      };
    }

    return {
      id: config.id,
      organizationId: config.organizationId,
      modelVersion: config.modelVersion,
      isActive: config.isActive,
      healthWeights: (config.healthWeights as Record<string, number>) ?? { ...DEFAULT_HEALTH_WEIGHTS },
      decayLambdas: (config.decayLambdas as Record<string, number>) ?? { ...DEFAULT_DECAY_LAMBDAS },
      thresholds: (config.thresholds as any) ?? { ...DEFAULT_THRESHOLDS },
      createdAt: config.createdAt,
      updatedAt: config.updatedAt,
    };
  }

  /**
   * Updates or creates scoring configuration for a tenant with validation.
   */
  async updateScoringConfig(
    organizationId: string,
    input: UpdateCustomerScoringConfigInput
  ): Promise<CustomerScoringConfigDTO> {
    const modelVersion = input.modelVersion?.trim() || DEFAULT_MODEL_VERSION;

    const healthWeights = input.healthWeights ?? DEFAULT_HEALTH_WEIGHTS;
    for (const [key, val] of Object.entries(healthWeights)) {
      if (typeof val !== "number" || val < 0) {
        throw AppError.badRequest(`Invalid weight for factor '${key}'. Weights must be non-negative numbers.`);
      }
    }

    const decayLambdas = input.decayLambdas ?? DEFAULT_DECAY_LAMBDAS;
    for (const [channel, lambda] of Object.entries(decayLambdas)) {
      if (typeof lambda !== "number" || lambda < 0) {
        throw AppError.badRequest(`Invalid decay lambda for channel '${channel}'. Must be non-negative.`);
      }
    }

    const thresholds = {
      ...DEFAULT_THRESHOLDS,
      ...(input.thresholds || {}),
      tiers: {
        ...DEFAULT_THRESHOLDS.tiers,
        ...(input.thresholds?.tiers || {}),
      },
    };

    const saved = await this.db.customerScoringConfig.upsert({
      where: {
        organizationId_modelVersion: {
          organizationId,
          modelVersion,
        },
      },
      create: {
        organizationId,
        modelVersion,
        isActive: input.isActive ?? true,
        healthWeights: healthWeights as any,
        decayLambdas: decayLambdas as any,
        thresholds: thresholds as any,
      },
      update: {
        isActive: input.isActive ?? true,
        healthWeights: healthWeights as any,
        decayLambdas: decayLambdas as any,
        thresholds: thresholds as any,
      },
    });

    return {
      id: saved.id,
      organizationId: saved.organizationId,
      modelVersion: saved.modelVersion,
      isActive: saved.isActive,
      healthWeights: saved.healthWeights as Record<string, number>,
      decayLambdas: saved.decayLambdas as Record<string, number>,
      thresholds: saved.thresholds as any,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    };
  }

  /**
   * Calculates explainable Customer Health Score for a canonical customer.
   */
  async calculateCustomerHealth(
    organizationId: string,
    customerId: string,
    options: ScoreCalculationOptions = {}
  ): Promise<CustomerHealthScoreResult> {
    const calculationTime = options.now ?? new Date();

    // 1. Fetch Customer strictly scoped to tenant
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
      include: {
        deals: { where: { organizationId } },
      },
    });

    if (!customer) {
      throw AppError.notFound("Customer not found in this organization.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    // 2. Fetch tenant config
    const config = await this.getScoringConfig(organizationId);

    // 3. Fetch related customer timeline events (all activities/channels)
    const timelineEvents = await this.db.customerTimelineEvent.findMany({
      where: { customerId, organizationId },
      orderBy: { timestamp: "desc" },
      take: 200,
    });

    // 4. Fetch related invoices (by dealId or clientId)
    const dealIds = (customer.deals || []).map((d: any) => d.id).filter(Boolean);
    const invoiceConditions: Prisma.InvoiceWhereInput[] = [];
    if (dealIds.length > 0) {
      invoiceConditions.push({ dealId: { in: dealIds } });
    }
    invoiceConditions.push({ clientId: customerId });

    const invoices = await this.db.invoice.findMany({
      where: {
        organizationId,
        OR: invoiceConditions,
      },
      take: 50,
    });

    // 5. Evaluate Individual Factors
    const factors: ScoreFactorDetail[] = [];
    const evidenceIds: string[] = [];

    // --- Factor 1: Communication & Activity Recency ---
    const recencyFactor = this.evaluateRecencyFactor(
      timelineEvents,
      config.decayLambdas,
      config.healthWeights.RECENCY_DECAY ?? DEFAULT_HEALTH_WEIGHTS.RECENCY_DECAY,
      calculationTime
    );
    factors.push(recencyFactor);
    recencyFactor.evidence.forEach((e) => evidenceIds.push(e.entityId));

    // --- Factor 2: Engagement Breadth & Frequency ---
    const breadthFactor = this.evaluateBreadthFactor(
      timelineEvents,
      config.healthWeights.ENGAGEMENT_BREADTH ?? DEFAULT_HEALTH_WEIGHTS.ENGAGEMENT_BREADTH,
      calculationTime
    );
    factors.push(breadthFactor);
    breadthFactor.evidence.forEach((e) => evidenceIds.push(e.entityId));

    // --- Factor 3: Deal Velocity & Pipeline Health ---
    const pipelineFactor = this.evaluatePipelineFactor(
      customer.deals,
      config.healthWeights.PIPELINE_HEALTH ?? DEFAULT_HEALTH_WEIGHTS.PIPELINE_HEALTH
    );
    factors.push(pipelineFactor);
    pipelineFactor.evidence.forEach((e) => evidenceIds.push(e.entityId));

    // --- Factor 4: Payment & Billing Health ---
    const billingFactor = this.evaluateBillingFactor(
      invoices,
      config.healthWeights.BILLING_HEALTH ?? DEFAULT_HEALTH_WEIGHTS.BILLING_HEALTH
    );
    factors.push(billingFactor);
    billingFactor.evidence.forEach((e) => evidenceIds.push(e.entityId));

    // --- Factor 5: Lifecycle & Consent Stability ---
    const lifecycleFactor = this.evaluateLifecycleFactor(
      customer,
      config.healthWeights.LIFECYCLE_CONSENT ?? DEFAULT_HEALTH_WEIGHTS.LIFECYCLE_CONSENT
    );
    factors.push(lifecycleFactor);
    lifecycleFactor.evidence.forEach((e) => evidenceIds.push(e.entityId));

    // 6. Aggregate Health Score (Sum of weighted scores normalized by active weights)
    const totalWeight = factors.reduce((sum, f) => sum + f.weight, 0);
    const rawAggregate = totalWeight > 0
      ? factors.reduce((sum, f) => sum + (f.normalizedScore * f.weight), 0) / totalWeight
      : 50;

    const healthScore = Math.round(Math.min(100, Math.max(0, rawAggregate)) * 10) / 10;
    const tier = this.determineHealthTier(healthScore, config.thresholds.tiers);

    // 7. Calculate Historical Trend
    const previousSnapshot = await this.db.customerScoreSnapshot.findFirst({
      where: {
        organizationId,
        customerId,
        calculatedAt: {
          lt: calculationTime,
          gte: new Date(calculationTime.getTime() - (config.thresholds.trendWindowDays * 86400000)),
        },
      },
      orderBy: { calculatedAt: "desc" },
    });

    let trend: ScoreTrend = "NEW";
    let trendDelta = 0;

    if (previousSnapshot) {
      trendDelta = Math.round((healthScore - previousSnapshot.healthScore) * 10) / 10;
      if (trendDelta >= config.thresholds.trendDeltaThreshold) {
        trend = "INCREASING";
      } else if (trendDelta <= -config.thresholds.trendDeltaThreshold) {
        trend = "DECREASING";
      } else {
        trend = "STABLE";
      }
    }

    // 8. Calculate parallel engagement score
    const engagementScore = this.computeAggregateEngagementScore(
      timelineEvents,
      config.decayLambdas,
      calculationTime
    );

    // 9. Persist snapshot if requested (default true on explicit calculate, or when persistSnapshot=true)
    let snapshotId: string | undefined;
    if (options.persistSnapshot !== false) {
      const snapshot = await this.db.customerScoreSnapshot.create({
        data: {
          organizationId,
          customerId,
          healthScore,
          engagementScore,
          trend,
          trendDelta,
          modelVersion: config.modelVersion,
          factors: factors as any,
          evidenceReferences: Array.from(new Set(evidenceIds)),
          calculatedAt: calculationTime,
        },
      });
      snapshotId = snapshot.id;
    }

    return {
      customerId,
      healthScore,
      tier,
      trend,
      trendDelta,
      modelVersion: config.modelVersion,
      calculatedAt: calculationTime,
      factors,
      evidenceIds: Array.from(new Set(evidenceIds)),
      snapshotId,
    };
  }

  /**
   * Calculates customer Relationship & Engagement Score with channel recency decay breakdown.
   */
  async calculateCustomerEngagement(
    organizationId: string,
    customerId: string,
    options: ScoreCalculationOptions = {}
  ): Promise<CustomerEngagementScoreResult> {
    const calculationTime = options.now ?? new Date();

    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
      select: { id: true },
    });

    if (!customer) {
      throw AppError.notFound("Customer not found in this organization.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    const config = await this.getScoringConfig(organizationId);

    const timelineEvents = await this.db.customerTimelineEvent.findMany({
      where: { customerId, organizationId },
      orderBy: { timestamp: "desc" },
      take: 300,
    });

    // Group activities by channel
    const channelMap = new Map<string, { count: number; latest: Date | null; activities: any[] }>();
    const activitiesList: Array<{
      id: string;
      type: string;
      channel?: string;
      occurredAt: Date;
      daysSince: number;
      contribution: number;
    }> = [];
    const evidenceIds: string[] = [];

    for (const ev of timelineEvents) {
      const channel = (ev.channel || "TIMELINE").toUpperCase();
      const occurredAt = ev.timestamp ? new Date(ev.timestamp) : new Date(ev.createdAt);
      const daysSince = Math.max(0, (calculationTime.getTime() - occurredAt.getTime()) / 86400000);
      const lambda = config.decayLambdas[channel] ?? config.decayLambdas.DEFAULT ?? DEFAULT_DECAY_LAMBDAS.DEFAULT;

      const baseWeight = 10;
      const contribution = Math.round(computeDecay(baseWeight, daysSince, lambda) * 100) / 100;

      activitiesList.push({
        id: ev.id,
        type: ev.eventType,
        channel,
        occurredAt,
        daysSince: Math.round(daysSince * 10) / 10,
        contribution,
      });

      evidenceIds.push(ev.id);

      if (!channelMap.has(channel)) {
        channelMap.set(channel, { count: 0, latest: null, activities: [] });
      }
      const entry = channelMap.get(channel)!;
      entry.count += 1;
      if (!entry.latest || occurredAt > entry.latest) {
        entry.latest = occurredAt;
      }
      entry.activities.push(contribution);
    }

    const channelBreakdown: ChannelDecayContribution[] = Array.from(channelMap.entries()).map(
      ([channel, data]) => {
        const daysSinceLatest = data.latest
          ? Math.round(Math.max(0, (calculationTime.getTime() - data.latest.getTime()) / 86400000) * 10) / 10
          : null;
        const decayedSum = data.activities.reduce((sum, c) => sum + c, 0);

        return {
          channel,
          activityCount: data.count,
          latestActivityAt: data.latest,
          daysSinceLatest,
          decayedContribution: Math.round(decayedSum * 10) / 10,
        };
      }
    );

    const totalDecayed = activitiesList.reduce((sum, a) => sum + a.contribution, 0);
    // Scaled engagement score bounded between 0 and 100
    const engagementScore = Math.min(100, Math.round((Math.min(100, totalDecayed * 1.5)) * 10) / 10);

    // Trend
    const previousSnapshot = await this.db.customerScoreSnapshot.findFirst({
      where: {
        organizationId,
        customerId,
        calculatedAt: {
          lt: calculationTime,
          gte: new Date(calculationTime.getTime() - (config.thresholds.trendWindowDays * 86400000)),
        },
      },
      orderBy: { calculatedAt: "desc" },
    });

    let trend: ScoreTrend = "NEW";
    let trendDelta = 0;
    if (previousSnapshot) {
      trendDelta = Math.round((engagementScore - previousSnapshot.engagementScore) * 10) / 10;
      if (trendDelta >= config.thresholds.trendDeltaThreshold) {
        trend = "INCREASING";
      } else if (trendDelta <= -config.thresholds.trendDeltaThreshold) {
        trend = "DECREASING";
      } else {
        trend = "STABLE";
      }
    }

    const breadthFactor = this.evaluateBreadthFactor(
      timelineEvents,
      config.healthWeights.ENGAGEMENT_BREADTH ?? DEFAULT_HEALTH_WEIGHTS.ENGAGEMENT_BREADTH,
      calculationTime
    );

    const recencyFactor = this.evaluateRecencyFactor(
      timelineEvents,
      config.decayLambdas,
      config.healthWeights.RECENCY_DECAY ?? DEFAULT_HEALTH_WEIGHTS.RECENCY_DECAY,
      calculationTime
    );

    return {
      customerId,
      engagementScore,
      trend,
      trendDelta,
      modelVersion: config.modelVersion,
      calculatedAt: calculationTime,
      channelBreakdown,
      activities: activitiesList.slice(0, 50),
      factors: [recencyFactor, breadthFactor],
      evidenceIds: Array.from(new Set(evidenceIds)),
    };
  }

  /**
   * Retrieves historical score snapshots for a customer.
   */
  async getScoreHistory(
    organizationId: string,
    customerId: string,
    limit = 20,
    offset = 0
  ): Promise<{ snapshots: any[]; total: number }> {
    const customer = await this.db.customer.findFirst({
      where: { id: customerId, organizationId },
      select: { id: true },
    });

    if (!customer) {
      throw AppError.notFound("Customer not found in this organization.", ErrorCode.CUSTOMER_NOT_FOUND);
    }

    const [snapshots, total] = await Promise.all([
      this.db.customerScoreSnapshot.findMany({
        where: { customerId, organizationId },
        orderBy: { calculatedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      this.db.customerScoreSnapshot.count({
        where: { customerId, organizationId },
      }),
    ]);

    return { snapshots, total };
  }

  // ==========================================
  // Private Deterministic Factor Evaluators
  // ==========================================

  private evaluateRecencyFactor(
    timelineEvents: any[],
    decayLambdas: Record<string, number>,
    weight: number,
    now: Date
  ): ScoreFactorDetail {
    const validEvents = timelineEvents.filter((e) => e.timestamp || e.createdAt);

    if (validEvents.length === 0) {
      return {
        factorId: "RECENCY_DECAY",
        factorName: "Interaction Recency",
        category: "ENGAGEMENT",
        rawValue: 0,
        normalizedScore: 20,
        weight,
        weightedScore: Math.round(20 * weight * 10) / 10,
        impact: "NEGATIVE",
        explanation: "No recent customer activity or communication recorded.",
        evidence: [],
      };
    }

    const latest = validEvents[0];
    const latestDate = new Date(latest.timestamp ?? latest.createdAt);
    const daysSince = Math.max(0, (now.getTime() - latestDate.getTime()) / 86400000);
    const channel = (latest.channel || "TIMELINE").toUpperCase();
    const lambda = decayLambdas[channel] ?? decayLambdas.DEFAULT ?? DEFAULT_DECAY_LAMBDAS.DEFAULT;

    // Decay formula: 100 * e^(-lambda * daysSince)
    const normalizedScore = Math.round(Math.min(100, Math.max(0, computeDecay(100, daysSince, lambda))) * 10) / 10;
    const impact = normalizedScore >= 70 ? "POSITIVE" : normalizedScore >= 40 ? "NEUTRAL" : "NEGATIVE";

    const evidence: FactorEvidenceReference[] = [
      {
        entityType: "CustomerTimelineEvent",
        entityId: latest.id,
        timestamp: latestDate,
        description: `Latest interaction via ${channel} on ${latestDate.toISOString().split("T")[0]} (${Math.round(daysSince)} days ago).`,
        metadata: { channel, daysSince: Math.round(daysSince * 10) / 10, eventType: latest.eventType },
      },
    ];

    return {
      factorId: "RECENCY_DECAY",
      factorName: "Interaction Recency",
      category: "ENGAGEMENT",
      rawValue: Math.round(daysSince * 10) / 10,
      normalizedScore,
      weight,
      weightedScore: Math.round(normalizedScore * weight * 10) / 10,
      impact,
      explanation: `Latest customer interaction was ${Math.round(daysSince)} day(s) ago via ${channel}, yielding a recency score of ${normalizedScore}/100.`,
      evidence,
    };
  }

  private evaluateBreadthFactor(
    timelineEvents: any[],
    weight: number,
    now: Date
  ): ScoreFactorDetail {
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000);
    const recentEvents = timelineEvents.filter((e) => {
      const d = new Date(e.timestamp ?? e.createdAt);
      return d >= thirtyDaysAgo;
    });

    const channels = new Set<string>();
    recentEvents.forEach((e) => {
      if (e.channel) channels.add(e.channel.toUpperCase());
    });

    // Score based on activity count and channel diversity in last 30 days
    // 1 channel + 1-2 events: ~40-60, 2+ channels + 5+ events: ~80-100
    const countScore = Math.min(60, recentEvents.length * 10);
    const diversityScore = Math.min(40, channels.size * 20);
    const normalizedScore = Math.min(100, countScore + diversityScore);
    const impact = normalizedScore >= 60 ? "POSITIVE" : normalizedScore >= 30 ? "NEUTRAL" : "NEGATIVE";

    const evidence: FactorEvidenceReference[] = recentEvents.slice(0, 5).map((e) => ({
      entityType: "CustomerTimelineEvent",
      entityId: e.id,
      timestamp: e.timestamp ?? e.createdAt,
      description: `${e.eventType} via ${e.channel || "direct"}`,
      metadata: { eventType: e.eventType, channel: e.channel },
    }));

    return {
      factorId: "ENGAGEMENT_BREADTH",
      factorName: "Multi-Channel Engagement Breadth",
      category: "ENGAGEMENT",
      rawValue: recentEvents.length,
      normalizedScore,
      weight,
      weightedScore: Math.round(normalizedScore * weight * 10) / 10,
      impact,
      explanation: `${recentEvents.length} touchpoints across ${channels.size} channel(s) in the past 30 days.`,
      evidence,
    };
  }

  private evaluatePipelineFactor(deals: any[], weight: number): ScoreFactorDetail {
    if (!deals || deals.length === 0) {
      return {
        factorId: "PIPELINE_HEALTH",
        factorName: "Deal Pipeline Health",
        category: "FINANCIAL",
        rawValue: 0,
        normalizedScore: 50,
        weight,
        weightedScore: Math.round(50 * weight * 10) / 10,
        impact: "NEUTRAL",
        explanation: "No deals currently associated with this customer.",
        evidence: [],
      };
    }

    let wonCount = 0;
    let openCount = 0;
    let lostCount = 0;
    const evidence: FactorEvidenceReference[] = [];

    deals.forEach((d) => {
      if (d.stage === DealStage.WON) wonCount++;
      else if (d.stage === DealStage.LOST) lostCount++;
      else openCount++;

      evidence.push({
        entityType: "Deal",
        entityId: d.id,
        timestamp: d.updatedAt ?? d.createdAt,
        description: `Deal '${d.name}' (${d.stage}) - ${d.amount ? `$${d.amount}` : "N/A"}`,
        metadata: { stage: d.stage, amount: d.amount },
      });
    });

    // Score: Won deals contribute 35 each (max 70), open deals contribute 15 each (max 30), lost deducts 10 each
    const baseScore = 50 + (wonCount * 25) + (openCount * 10) - (lostCount * 15);
    const normalizedScore = Math.min(100, Math.max(10, baseScore));
    const impact = normalizedScore >= 70 ? "POSITIVE" : normalizedScore >= 45 ? "NEUTRAL" : "NEGATIVE";

    return {
      factorId: "PIPELINE_HEALTH",
      factorName: "Deal Pipeline Health",
      category: "FINANCIAL",
      rawValue: deals.length,
      normalizedScore,
      weight,
      weightedScore: Math.round(normalizedScore * weight * 10) / 10,
      impact,
      explanation: `${deals.length} deal(s) on record: ${wonCount} won, ${openCount} in progress, ${lostCount} lost.`,
      evidence: evidence.slice(0, 5),
    };
  }

  private evaluateBillingFactor(invoices: any[], weight: number): ScoreFactorDetail {
    if (!invoices || invoices.length === 0) {
      return {
        factorId: "BILLING_HEALTH",
        factorName: "Billing & Invoicing Health",
        category: "FINANCIAL",
        rawValue: 0,
        normalizedScore: 60,
        weight,
        weightedScore: Math.round(60 * weight * 10) / 10,
        impact: "NEUTRAL",
        explanation: "No invoice records on file for customer or associated company.",
        evidence: [],
      };
    }

    let paidCount = 0;
    let overdueCount = 0;
    let pendingCount = 0;
    const evidence: FactorEvidenceReference[] = [];

    invoices.forEach((inv) => {
      if (inv.status === InvoiceStatus.PAID) paidCount++;
      else if (inv.status === InvoiceStatus.OVERDUE) overdueCount++;
      else pendingCount++;

      evidence.push({
        entityType: "Invoice",
        entityId: inv.id,
        timestamp: inv.createdAt,
        description: `Invoice ${inv.invoiceNumber || inv.id} (${inv.status}) - ${inv.total ? `$${inv.total}` : ""}`,
        metadata: { status: inv.status, total: inv.total },
      });
    });

    // 100% paid = 100, each overdue drops by 25
    const total = invoices.length;
    const paidRatio = paidCount / total;
    const rawScore = (paidRatio * 80) + (pendingCount * 10) - (overdueCount * 30) + 20;
    const normalizedScore = Math.min(100, Math.max(10, Math.round(rawScore)));
    const impact = normalizedScore >= 70 ? "POSITIVE" : normalizedScore >= 50 ? "NEUTRAL" : "NEGATIVE";

    return {
      factorId: "BILLING_HEALTH",
      factorName: "Billing & Invoicing Health",
      category: "FINANCIAL",
      rawValue: total,
      normalizedScore,
      weight,
      weightedScore: Math.round(normalizedScore * weight * 10) / 10,
      impact,
      explanation: `${paidCount}/${total} invoices paid on time, ${overdueCount} overdue.`,
      evidence: evidence.slice(0, 5),
    };
  }

  private evaluateLifecycleFactor(customer: any, weight: number): ScoreFactorDetail {
    let lifecycleBase = 50;
    switch (customer.lifecycleState) {
      case "ACTIVE":
        lifecycleBase = 90;
        break;
      case "QUALIFIED":
        lifecycleBase = 75;
        break;
      case "LEAD":
      case "PROSPECT":
        lifecycleBase = 60;
        break;
      case "INACTIVE":
        lifecycleBase = 35;
        break;
      case "CHURNED":
        lifecycleBase = 15;
        break;
      default:
        lifecycleBase = 50;
    }

    // Consent penalty if doNotContact is true
    let dncPenalty = 0;
    if (customer.doNotContact) {
      dncPenalty = 20;
    }

    const normalizedScore = Math.max(10, lifecycleBase - dncPenalty);
    const impact = normalizedScore >= 70 ? "POSITIVE" : normalizedScore >= 45 ? "NEUTRAL" : "NEGATIVE";

    const evidence: FactorEvidenceReference[] = [
      {
        entityType: "Customer",
        entityId: customer.id,
        timestamp: customer.updatedAt ?? customer.createdAt,
        description: `Customer lifecycle state: ${customer.lifecycleState}, doNotContact: ${customer.doNotContact ? "TRUE" : "FALSE"}`,
        metadata: {
          lifecycleState: customer.lifecycleState,
          doNotContact: customer.doNotContact,
          canonicalType: customer.canonicalType,
        },
      },
    ];

    return {
      factorId: "LIFECYCLE_CONSENT",
      factorName: "Lifecycle & Consent Stability",
      category: "LIFECYCLE",
      rawValue: normalizedScore,
      normalizedScore,
      weight,
      weightedScore: Math.round(normalizedScore * weight * 10) / 10,
      impact,
      explanation: `Customer is in '${customer.lifecycleState}' lifecycle state${customer.doNotContact ? " with active doNotContact restriction" : ""}.`,
      evidence,
    };
  }

  private computeAggregateEngagementScore(
    timelineEvents: any[],
    decayLambdas: Record<string, number>,
    now: Date
  ): number {
    if (timelineEvents.length === 0) return 0;

    let totalDecayed = 0;
    for (const ev of timelineEvents) {
      const channel = (ev.channel || "TIMELINE").toUpperCase();
      const occurredAt = ev.timestamp ? new Date(ev.timestamp) : new Date(ev.createdAt);
      const daysSince = Math.max(0, (now.getTime() - occurredAt.getTime()) / 86400000);
      const lambda = decayLambdas[channel] ?? decayLambdas.DEFAULT ?? DEFAULT_DECAY_LAMBDAS.DEFAULT;
      totalDecayed += computeDecay(10, daysSince, lambda);
    }

    return Math.min(100, Math.round(totalDecayed * 1.5 * 10) / 10);
  }

  private determineHealthTier(score: number, tiers: { excellent: number; good: number; atRisk: number }): HealthTier {
    if (score >= (tiers.excellent ?? DEFAULT_THRESHOLDS.tiers.excellent)) return "EXCELLENT";
    if (score >= (tiers.good ?? DEFAULT_THRESHOLDS.tiers.good)) return "GOOD";
    if (score >= (tiers.atRisk ?? DEFAULT_THRESHOLDS.tiers.atRisk)) return "AT_RISK";
    return "CRITICAL";
  }
}

export const customerHealthService = new CustomerHealthService();
