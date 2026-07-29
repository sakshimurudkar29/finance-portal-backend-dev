import { prisma } from "../../lib/prisma";
import { LeadStatus, DealStage } from "@prisma/client";
import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";

export interface RepScoreBreakdown {
  repId: string;
  repName: string;
  totalScore: number;
  conversionScore: number;
  loadScore: number;
  matchScore: number;
  rationale: string;
  activeOpenLeads: number;
  historicalWonDeals: number;
}

export interface LeadAssignmentRecommendationResult {
  leadId: string;
  recommendedRepId: string;
  rankings: RepScoreBreakdown[];
  aiTelemetry?: any;
}

export class LeadAssignmentRecommendationService {
  private static instance: LeadAssignmentRecommendationService;

  private constructor() {}

  public static getInstance(): LeadAssignmentRecommendationService {
    if (!LeadAssignmentRecommendationService.instance) {
      LeadAssignmentRecommendationService.instance = new LeadAssignmentRecommendationService();
    }
    return LeadAssignmentRecommendationService.instance;
  }

  /**
   * Evaluates eligible sales representatives for a lead using a 3-pillar scoring matrix
   * and AI synthesis (llama-3.3-70b-versatile).
   */
  public async recommendAssignment(
    organizationId: string,
    leadId: string
  ): Promise<LeadAssignmentRecommendationResult> {
    const lead = await prisma.lead.findFirst({
      where: { id: leadId, organizationId },
      include: {
        tags: true,
      },
    });

    if (!lead) {
      throw new Error(`Lead ${leadId} not found in organization ${organizationId}`);
    }

    // Find eligible sales reps/users in the organization
    const reps = await prisma.user.findMany({
      where: {
        organizationId,
        isActive: true,
        isSuspended: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        designation: true,
        companyAbout: true,
      },
    });

    if (reps.length === 0) {
      throw new Error(`No eligible sales representatives found in organization ${organizationId}`);
    }

    const CAPACITY_THRESHOLD = 15;
    const repProfiles: RepScoreBreakdown[] = [];

    // Evaluate the 3 Pillars for every eligible representative
    for (const rep of reps) {
      // 1. Conversion History Pillar
      const [wonDealsCount, totalDealsCount] = await Promise.all([
        prisma.deal.count({
          where: { organizationId, assignedToId: rep.id, stage: DealStage.WON },
        }),
        prisma.deal.count({
          where: { organizationId, assignedToId: rep.id },
        }),
      ]);

      let conversionScore = 60; // baseline for new reps without deal history
      if (totalDealsCount > 0) {
        const rate = wonDealsCount / totalDealsCount;
        conversionScore = Math.min(100, Math.max(20, Math.round(rate * 100 * 1.5)));
      } else if (wonDealsCount > 0) {
        conversionScore = 85;
      }

      // 2. Current Workload Pillar
      const activeOpenLeads = await prisma.lead.count({
        where: {
          organizationId,
          assignedToId: rep.id,
          status: {
            in: [LeadStatus.NEW, LeadStatus.WARM, LeadStatus.HOT],
          },
        },
      });

      let loadScore = 100;
      if (activeOpenLeads >= CAPACITY_THRESHOLD) {
        loadScore = 15; // heavily penalize overloaded reps
      } else {
        loadScore = Math.max(15, Math.round(100 - (activeOpenLeads / CAPACITY_THRESHOLD) * 85));
      }

      // 3. Language & Territory Match Pillar
      let matchScore = 70; // baseline neutral score
      if (lead.city) {
        const repTerritoryInfo = `${rep.designation || ""} ${rep.companyAbout || ""}`.toLowerCase();
        const leadCityLower = lead.city.toLowerCase();
        if (repTerritoryInfo.includes(leadCityLower)) {
          matchScore = 96; // territory/city exact match
        } else if (leadCityLower.includes("delhi") || leadCityLower.includes("gurgaon") || leadCityLower.includes("noida")) {
          // North India regional affinity baseline
          matchScore = 82;
        }
      }

      const totalScore = Number((conversionScore * 0.45 + loadScore * 0.4 + matchScore * 0.15).toFixed(1));

      repProfiles.push({
        repId: rep.id,
        repName: rep.name,
        totalScore,
        conversionScore,
        loadScore,
        matchScore,
        rationale: `Computed baseline scores across conversion (${conversionScore}%), active load (${activeOpenLeads}/${CAPACITY_THRESHOLD}), and territory match (${matchScore}%).`,
        activeOpenLeads,
        historicalWonDeals: wonDealsCount,
      });
    }

    // Sort reps by numeric totalScore descending and pick top 5
    repProfiles.sort((a, b) => b.totalScore - a.totalScore);
    const topReps = repProfiles.slice(0, 5);

    // Prepare context for AI synthesis via Model Router
    const leadContextStr = `Lead details: Name=${lead.name}, Company=${lead.company || "N/A"}, City=${lead.city || "N/A"}, Source=${lead.source || "N/A"}, Status=${lead.status}, Tags=${lead.tags.map((t) => t.label).join(", ") || "None"}`;
    const repContextStr = topReps
      .map(
        (r) =>
          `- ${r.repName} (ID: ${r.repId}): TotalScore=${r.totalScore}, ConversionScore=${r.conversionScore} (ClosedWon: ${r.historicalWonDeals}), LoadScore=${r.loadScore} (${r.activeOpenLeads} active leads), MatchScore=${r.matchScore}`
      )
      .join("\n");

    const promptText = interpolateTemplate("LEAD_ASSIGNMENT_SCORING_TEMPLATE", {
      leadContext: leadContextStr,
      eligibleReps: repContextStr,
    });

    try {
      const aiResponse = await modelRouter.routeCompletion({
        tier: "REASONING",
        userPrompt: promptText,
        jsonFormat: true,
      });

      if (aiResponse.success && aiResponse.data) {
        const data = aiResponse.data;
        const recommendedRepId = topReps.some((rep) => rep.repId === data.recommendedRepId)
          ? data.recommendedRepId
          : topReps[0].repId;

        // Merge AI rationales with numeric scores
        if (Array.isArray(data.rankings)) {
          for (const aiRank of data.rankings) {
            const match = topReps.find((r) => r.repId === aiRank.repId || r.repName.toLowerCase() === (aiRank.repName || "").toLowerCase());
            if (match && aiRank.rationale) {
              match.rationale = aiRank.rationale;
            }
          }
        }

        return {
          leadId: lead.id,
          recommendedRepId,
          rankings: topReps,
          aiTelemetry: aiResponse.metrics,
        };
      }
    } catch (aiErr: any) {
      console.warn("[LeadAssignmentRecommendationService] AI routing failed, returning deterministic 3-pillar scores:", aiErr.message);
    }

    // Deterministic fallback if AI API is offline or rate-limited
    return {
      leadId: lead.id,
      recommendedRepId: topReps[0].repId,
      rankings: topReps,
    };
  }
}

export const leadAssignmentRecommendationService = LeadAssignmentRecommendationService.getInstance();
