import { prisma } from "../../lib/prisma";
import {
  LeadActivityType,
  LeadAssignmentStrategy,
} from "@prisma/client";
import { leadAssignmentRecommendationService, LeadAssignmentRecommendationResult } from "../ai/leadAssignmentRecommendation.service";
import { ingestNotificationEvent } from "../notification/eventIngestion.service";

export type AssignmentStrategy = "round_robin" | "load_balanced" | "ai_recommendation" | "manual";

export interface AssignmentRuleConfig {
  id?: string;
  name?: string;
  strategy: AssignmentStrategy;
  enabled?: boolean;
  fallbackRepId?: string;
  targetRoleIds?: string[];
}

export interface AssignmentExecutionResult {
  success: boolean;
  leadId: string;
  assignedToId: string;
  assignedToName?: string;
  strategyUsed: AssignmentStrategy;
  recommendation?: LeadAssignmentRecommendationResult;
  aiTelemetry?: any;
}

export class AssignmentRulesService {
  private static instance: AssignmentRulesService;
  private inMemoryRules: Record<string, AssignmentRuleConfig> = {};

  private constructor() { }

  public static getInstance(): AssignmentRulesService {
    if (!AssignmentRulesService.instance) {
      AssignmentRulesService.instance = new AssignmentRulesService();
    }
    return AssignmentRulesService.instance;
  }

  /**
   * Retrieves configured lead assignment rule for the organization
   */
  public async getAssignmentRule(organizationId: string): Promise<AssignmentRuleConfig> {
    if (this.inMemoryRules[organizationId]) {
      return this.inMemoryRules[organizationId];
    }
    return {
      strategy: "ai_recommendation",
      enabled: true,
      name: "✨ AI Recommendation Strategy",
    };
  }

  /**
   * Updates or saves lead assignment rule configuration
   */
  public async saveAssignmentRule(organizationId: string, config: AssignmentRuleConfig): Promise<AssignmentRuleConfig> {
    const updated: AssignmentRuleConfig = {
      ...config,
      enabled: config.enabled ?? true,
    };
    this.inMemoryRules[organizationId] = updated;
    return updated;
  }

  /**
   * Executes the assignment rule for a lead.
   * If strategy === "ai_recommendation", automatically runs the multi-factor AI scoring engine
   * and assigns the lead to the top recommended rep.
   */
  public async executeAssignmentRule(
    organizationId: string,
    leadId: string,
    ruleOverride?: AssignmentRuleConfig,
    performedByUserId?: string
  ): Promise<AssignmentExecutionResult> {
    const rule =
      ruleOverride || (await this.getAssignmentRule(organizationId));

    const lead = await prisma.lead.findFirst({
      where: {
        id: leadId,
        organizationId,
      },
      select: {
        id: true,
        name: true,
        assignedToId: true,
        country: true,
        language: true,
        pinCode: true,
      },
    });

    if (!lead) {
      throw new Error(`Lead ${leadId} not found`);
    }

    let targetRepId: string | null = null;
    let recommendationResult:
      | LeadAssignmentRecommendationResult
      | undefined;

    if (rule.strategy === "ai_recommendation") {
      recommendationResult =
        await leadAssignmentRecommendationService.recommendAssignment(
          organizationId,
          leadId
        );

      targetRepId = recommendationResult.recommendedRepId;
    } else if (
      rule.strategy === "round_robin" ||
      rule.strategy === "load_balanced"
    ) {
      const reps = await prisma.user.findMany({
        where: {
          organizationId,
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (reps.length > 0) {
        targetRepId = rule.fallbackRepId || reps[0].id;
      }
    } else {
      targetRepId =
        rule.fallbackRepId || lead.assignedToId;
    }

    if (!targetRepId) {
      throw new Error(
        "Unable to determine target sales representative for lead assignment"
      );
    }

    const rep = await prisma.user.findFirst({
      where: {
        id: targetRepId,
        organizationId,
      },
      select: {
        id: true,
        name: true,
      },
    });

    if (!rep) {
      throw new Error(
        `Recommended assignee ${targetRepId} not found in organization ${organizationId}`
      );
    }
    const assignedById =
      performedByUserId || targetRepId;
    const strategyMap: Record<
      AssignmentStrategy,
      LeadAssignmentStrategy
    > = {
      round_robin:
        LeadAssignmentStrategy.ROUND_ROBIN,
      load_balanced:
        LeadAssignmentStrategy.EQUAL_DISTRIBUTION,
      ai_recommendation:
        LeadAssignmentStrategy.AI_RECOMMENDATION,
      manual:
        LeadAssignmentStrategy.MANUAL,
    };

    await prisma.$transaction([
      prisma.lead.update({
        where: {
          id: lead.id,
        },
        data: {
          assignedToId: targetRepId,
        },
      }),

      prisma.leadAssignment.create({
        data: {
          leadId: lead.id,
          assignedToId: targetRepId,
          assignedById,
        },
      }),

      prisma.leadActivity.create({
        data: {
          leadId: lead.id,
          type: LeadActivityType.ASSIGNED,
          message:
            rule.strategy === "ai_recommendation"
              ? "Lead automatically assigned via AI Recommendation Strategy"
              : "Lead assigned via routing rules",
          createdById: assignedById,
          metadata: {
            assignedToId: targetRepId,
            strategy: rule.strategy,
            aiScore:
              recommendationResult?.rankings?.[0]
                ?.totalScore,
          },
        },
      }),

      prisma.leadAssignmentHistory.create({
        data: {
          organizationId,
          leadId: lead.id,
          assignmentRuleId: null,
          strategy: strategyMap[rule.strategy],
          assignedToId: targetRepId,
          assignedById,
          country: lead.country,
          language: lead.language,
          pinCode: lead.pinCode,
          reason:
            rule.strategy === "ai_recommendation"
              ? "AI Recommendation"
              : "Assignment Rule",
        },
      }),
    ]);

    if (targetRepId !== performedByUserId) {
      try {
        await ingestNotificationEvent({
          eventId: `evt_lead_assigned_${lead.id}_${targetRepId}`,
          organizationId,
          eventType: "LEAD.ASSIGNED",
          aggregateType: "LEAD",
          aggregateId: lead.id,
          idempotencyKey: `${organizationId}:lead_assigned:${lead.id}:${targetRepId}`,
          actor: performedByUserId ? { id: performedByUserId } : undefined,
          targetRecipients: { userIds: [targetRepId] },
          payload: {
            leadId: lead.id,
            leadName: lead.name,
            assignedToId: targetRepId,
            message: `You've been assigned lead "${lead.name}" via ${
              rule.strategy === "ai_recommendation" ? "AI Best Match" : "Assignment Rules"
            }.`,
            metadata: { assignmentStrategy: rule.strategy },
          },
          priority: "normal",
          deepLink: `/leads/${lead.id}`,
          timestamp: new Date(),
        });
      } catch (e) {
        console.warn(
          "[AssignmentRulesService] Notification error:",
          e
        );
      }
    }

    return {
      success: true,
      leadId: lead.id,
      assignedToId: targetRepId,
      assignedToName: rep.name,
      strategyUsed: rule.strategy,
      recommendation: recommendationResult,
      aiTelemetry:
        recommendationResult?.aiTelemetry,
    };
  }
}

export const assignmentRulesService = AssignmentRulesService.getInstance();
