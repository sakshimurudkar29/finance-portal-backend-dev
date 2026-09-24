import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError } from "../../shared/error";
import {
  CreatePlaybookDto,
  PlaybookRecommendationDto,
} from "./contracts/types";
import { PlaybookRecommendationStatus, OpportunityType, DealStage } from "@prisma/client";

export class PlaybookEngineService {
  /**
   * Create or update a Sales Playbook with versioned steps and context matching rules
   */
  public async createPlaybook(
    organizationId: string,
    dto: CreatePlaybookDto
  ) {
    const playbook = await prisma.$transaction(async (tx) => {
      const pb = await tx.salesPlaybook.create({
        data: {
          organizationId,
          name: dto.name,
          description: dto.description,
          dealType: dto.dealType as OpportunityType | undefined,
          dealStage: dto.dealStage as DealStage | undefined,
          targetAudience: dto.targetAudience,
          isActive: true,
          currentVersion: 1,
        },
      });

      await tx.salesPlaybookVersion.create({
        data: {
          organizationId,
          playbookId: pb.id,
          versionNumber: 1,
          status: "PUBLISHED",
          rules: dto.rules as any,
          steps: dto.steps as any,
        },
      });

      return pb;
    });

    return this.getPlaybook(organizationId, playbook.id);
  }

  /**
   * Get playbook with current version details
   */
  public async getPlaybook(organizationId: string, playbookId: string) {
    const playbook = await prisma.salesPlaybook.findFirst({
      where: { id: playbookId, organizationId },
      include: {
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
      },
    });

    if (!playbook) {
      throw AppError.notFound(`Playbook ${playbookId} not found`);
    }

    return playbook;
  }

  /**
   * List playbooks in organization
   */
  public async listPlaybooks(organizationId: string) {
    return prisma.salesPlaybook.findMany({
      where: { organizationId, isActive: true },
      include: {
        versions: {
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /**
   * Adaptive Evaluation: Evaluate active playbooks against a deal context and generate recommendations
   */
  public async evaluatePlaybooksForDeal(
    organizationId: string,
    dealId: string
  ): Promise<PlaybookRecommendationDto[]> {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, organizationId },
      include: {
        health: true,
        risks: { where: { isActive: true } },
      },
    });

    if (!deal) {
      throw AppError.notFound(`Deal ${dealId} not found in organization`);
    }

    // Retrieve active playbooks with published versions
    const playbooks = await prisma.salesPlaybook.findMany({
      where: { organizationId, isActive: true },
      include: {
        versions: {
          where: { status: "PUBLISHED" },
          orderBy: { versionNumber: "desc" },
          take: 1,
        },
      },
    });

    const recommendations: PlaybookRecommendationDto[] = [];

    for (const playbook of playbooks) {
      if (!playbook.versions.length) continue;
      const version = playbook.versions[0];
      const rules = (version.rules as any) || {};

      let score = 1.0;
      let matches = true;

      // 1. Deal Type Rule
      if (playbook.dealType && playbook.dealType !== deal.opportunityType) {
        matches = false;
      }

      // 2. Deal Stage Rule
      if (playbook.dealStage && playbook.dealStage !== deal.stage) {
        matches = false;
      }

      // 3. Amount Rules
      if (rules.minAmount && deal.amount < rules.minAmount) {
        matches = false;
      }
      if (rules.maxAmount && deal.amount > rules.maxAmount) {
        matches = false;
      }

      // 4. Region Rule
      if (rules.region && deal.region !== rules.region) {
        matches = false;
      }

      if (!matches) continue;

      // Calculate context match score based on health and risk synergy
      if (deal.health && deal.health.score < 60) {
        score += 0.2; // High urgency
      }
      if (deal.risks && deal.risks.length > 0) {
        score += 0.1 * deal.risks.length;
      }

      // Upsert recommendation
      const rec = await prisma.salesPlaybookRecommendation.upsert({
        where: {
          id: `rec_${playbook.id}_${deal.id}`, // stable key
        },
        update: {
          contextMatchScore: score,
          versionId: version.id,
          recommendedSteps: version.steps as any,
          updatedAt: new Date(),
        },
        create: {
          id: `rec_${playbook.id}_${deal.id}`,
          organizationId,
          playbookId: playbook.id,
          dealId: deal.id,
          versionId: version.id,
          status: PlaybookRecommendationStatus.ACTIVE,
          contextMatchScore: score,
          recommendedSteps: version.steps as any,
        },
      });

      recommendations.push({
        id: rec.id,
        organizationId: rec.organizationId,
        playbookId: rec.playbookId,
        dealId: rec.dealId,
        playbookName: playbook.name,
        status: rec.status,
        contextMatchScore: rec.contextMatchScore,
        recommendedSteps: rec.recommendedSteps as any,
        createdAt: rec.createdAt,
      });
    }

    return recommendations.sort((a, b) => b.contextMatchScore - a.contextMatchScore);
  }

  /**
   * Action a recommendation (ACCEPT, DISMISS, or COMPLETE)
   */
  public async actionRecommendation(
    organizationId: string,
    recommendationId: string,
    action: "ACCEPT" | "DISMISS" | "COMPLETE"
  ) {
    const rec = await prisma.salesPlaybookRecommendation.findFirst({
      where: { id: recommendationId, organizationId },
    });

    if (!rec) {
      throw AppError.notFound(`Recommendation ${recommendationId} not found`);
    }

    let targetStatus: PlaybookRecommendationStatus;
    if (action === "ACCEPT") targetStatus = PlaybookRecommendationStatus.ACCEPTED;
    else if (action === "DISMISS") targetStatus = PlaybookRecommendationStatus.DISMISSED;
    else targetStatus = PlaybookRecommendationStatus.COMPLETED;

    return prisma.salesPlaybookRecommendation.update({
      where: { id: recommendationId },
      data: { status: targetStatus },
    });
  }
}

export const playbookEngineService = new PlaybookEngineService();

