import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { DealAgingVelocityService } from "../dealForecast/dealAgingVelocity.service";
import { DealSlippageService } from "../dealForecast/dealSlippage.service";
import {
  NbaActionType,
  NbaDecisionInput,
  NbaProposalDto,
  EvidenceReference,
} from "./types";

export class NbaEngineService {
  /**
   * Evaluate deal conditions and generate Next Best Action proposals
   */
  public static async generateProposalsForDeal(
    dealId: string,
    organizationId: string
  ): Promise<NbaProposalDto[]> {
    const deal = await prisma.deal.findFirst({
      where: { id: dealId, organizationId },
      include: {
        health: true,
        risks: { where: { isActive: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 10 },
        snapshots: true,
        nbaProposals: {
          orderBy: { createdAt: "desc" },
          include: { decidedBy: { select: { id: true, name: true, email: true } } },
        },
      },
    });

    if (!deal) {
      throw AppError.notFound("Deal not found");
    }

    // If deal is closed terminal (WON, LOST, DEAD), no new proposals needed
    if (["WON", "LOST", "DEAD"].includes(deal.stage)) {
      return (deal.nbaProposals || []).map(this.mapToDto);
    }

    const aging = DealAgingVelocityService.calculateDealAging(deal);
    const slippage = DealSlippageService.detectSlippage(deal);
    const health = deal.health;
    const activeRisks = deal.risks || [];

    const existingPending = (deal.nbaProposals || []).filter(
      (p: any) => p.status === "PENDING"
    );
    const pendingActionTypes = new Set(existingPending.map((p: any) => p.actionType));

    const proposedActions: Array<{
      actionType: NbaActionType;
      title: string;
      rationale: string;
      evidenceReferences: EvidenceReference[];
      priority: "HIGH" | "MEDIUM" | "LOW";
      suggestedPayload: Record<string, any>;
    }> = [];

    // Rule 1: Missing Decision Maker
    const dmRisk = activeRisks.find((r: any) => r.riskType === "MISSING_DECISION_MAKER");
    if (dmRisk && !pendingActionTypes.has("SCHEDULE_MEETING")) {
      proposedActions.push({
        actionType: "SCHEDULE_MEETING",
        title: "Schedule Executive Alignment & Multi-Threading Meeting",
        rationale:
          "No confirmed economic decision-maker has been mapped to this opportunity. Aligning executive sponsorship significantly increases win probability.",
        evidenceReferences: [
          {
            type: "RISK",
            id: dmRisk.id,
            detector: dmRisk.detector,
            severity: dmRisk.severity,
            timestamp: dmRisk.detectedAt,
            summary: dmRisk.reason,
          },
        ],
        priority: "HIGH",
        suggestedPayload: {
          recommendedMeetingType: "EXECUTIVE_ALIGNMENT",
          suggestedAttendees: ["C-Level", "VP", "Head of Department"],
        },
      });
    }

    // Rule 2: Expected Close Date Slippage
    if (slippage.isSlipped && !pendingActionTypes.has("UPDATE_CLOSE_DATE")) {
      proposedActions.push({
        actionType: "UPDATE_CLOSE_DATE",
        title: "Re-baseline Target Close Date & Timeline Milestones",
        rationale: `Deal has slipped ${slippage.daysSlipped} days past target while remaining open in ${deal.stage} stage. Updating close date restores forecast accuracy.`,
        evidenceReferences: [
          {
            type: "SLIPPAGE",
            timestamp: slippage.slippageTimestamp,
            summary: slippage.reason,
          },
        ],
        priority: slippage.daysSlipped > 30 ? "HIGH" : "MEDIUM",
        suggestedPayload: {
          currentCloseDate: slippage.currentCloseDate,
          daysSlipped: slippage.daysSlipped,
          suggestedExtensionDays: Math.min(60, Math.max(14, slippage.daysSlipped)),
        },
      });
    }

    // Rule 3: Inactivity or Weak Engagement
    const inactRisk = activeRisks.find((r: any) =>
      ["INACTIVITY", "WEAK_ENGAGEMENT"].includes(r.riskType)
    );
    if (inactRisk && !pendingActionTypes.has("SEND_FOLLOW_UP")) {
      proposedActions.push({
        actionType: "SEND_FOLLOW_UP",
        title: "Deploy Multi-Channel Value Re-engagement Cadence",
        rationale:
          "Deal momentum has dropped due to inactive prospect touchpoints over the past evaluation window.",
        evidenceReferences: [
          {
            type: "RISK",
            id: inactRisk.id,
            detector: inactRisk.detector,
            severity: inactRisk.severity,
            timestamp: inactRisk.detectedAt,
            summary: inactRisk.reason,
          },
        ],
        priority: inactRisk.severity === "HIGH" ? "HIGH" : "MEDIUM",
        suggestedPayload: {
          cadenceType: "VALUE_ADD_FOLLOW_UP",
          channel: "EMAIL_AND_PHONE",
        },
      });
    }

    // Rule 4: Pricing Issue or Commercial Objection
    const priceRisk = activeRisks.find((r: any) => r.riskType === "PRICING_ISSUE");
    if (priceRisk && !pendingActionTypes.has("REQUEST_DISCOUNT_APPROVAL")) {
      proposedActions.push({
        actionType: "REQUEST_DISCOUNT_APPROVAL",
        title: "Validate Commercial Structure & Pricing Concessions",
        rationale:
          "Pricing resistance or unassigned invoice blockers have stalled progression. Reviewing commercial flexibility can unlock budget signoff.",
        evidenceReferences: [
          {
            type: "RISK",
            id: priceRisk.id,
            detector: priceRisk.detector,
            severity: priceRisk.severity,
            timestamp: priceRisk.detectedAt,
            summary: priceRisk.reason,
          },
        ],
        priority: "HIGH",
        suggestedPayload: {
          dealAmount: deal.amount,
          currency: deal.currency,
          requestedAction: "MANAGER_PRICING_REVIEW",
        },
      });
    }

    // Rule 5: Stalled Stage Velocity in Contract / Closing
    const isLateStage = ["WARM", "HOT"].includes(deal.stage);
    if (isLateStage && aging.currentStageAgeDays > 21 && !pendingActionTypes.has("LEGAL_ESCALATION")) {
      proposedActions.push({
        actionType: "LEGAL_ESCALATION",
        title: "Initiate Legal & Procurement Review Escalation",
        rationale: `Deal has spent ${aging.currentStageAgeDays} days in ${deal.stage} stage without contract advancement. Expediting MSA/SOW approval is recommended.`,
        evidenceReferences: [
          {
            type: "VELOCITY",
            summary: `Current stage age of ${aging.currentStageAgeDays} days exceeds benchmark dwell tolerance.`,
          },
        ],
        priority: "HIGH",
        suggestedPayload: {
          department: "LEGAL_AND_PROCUREMENT",
          urgency: "HIGH",
        },
      });
    }

    // Persist new proposals
    for (const pa of proposedActions) {
      const created = await (prisma as any).dealNbaProposal.create({
        data: {
          dealId: deal.id,
          organizationId,
          actionType: pa.actionType,
          title: pa.title,
          rationale: pa.rationale,
          evidenceReferences: pa.evidenceReferences as any,
          priority: pa.priority,
          status: "PENDING",
          suggestedPayload: pa.suggestedPayload as any,
        },
      });
      existingPending.push(created);
    }

    // Fetch and return all proposals for this deal
    const allProposals = await (prisma as any).dealNbaProposal.findMany({
      where: { dealId: deal.id, organizationId },
      orderBy: { createdAt: "desc" },
    });

    return allProposals.map(this.mapToDto);
  }

  /**
   * Decide on an NBA proposal (ACCEPT or REJECT) with strict duplicate-execution protection
   */
  public static async decideProposal(
    proposalId: string,
    organizationId: string,
    userId: string,
    input: NbaDecisionInput
  ): Promise<NbaProposalDto> {
    const proposal = await (prisma as any).dealNbaProposal.findFirst({
      where: {
        id: proposalId,
        organizationId,
      },
      include: {
        deal: true,
      },
    });

    if (!proposal) {
      throw AppError.notFound("NBA Proposal not found");
    }

    // 1. Check if already decided
    if (proposal.status !== "PENDING") {
      throw AppError.badRequest(
        `Proposal has already been ${proposal.status.toLowerCase()} on ${proposal.decidedAt?.toISOString() || "earlier"}.`
      );
    }

    // 2. Duplicate Execution Protection for ACCEPT
    if (input.action === "ACCEPT") {
      if (proposal.executionId || proposal.executedAt) {
        throw AppError.conflict(
          "Action has already been executed. Duplicate execution was prevented."
        );
      }

      const executionId = `exec_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const now = new Date();

      // Hand off to CRM automation/activity log
      await prisma.dealActivity.create({
        data: {
          dealId: proposal.dealId,
          type: "NOTE",
          message: `Next Best Action "${proposal.title}" ACCEPTED by manager. Action Hand-off initialized (Execution Ref: ${executionId}).`,
        },
      });

      const updated = await (prisma as any).dealNbaProposal.update({
        where: { id: proposal.id },
        data: {
          status: "ACCEPTED",
          decidedById: userId,
          decidedAt: now,
          decisionNotes: input.notes ?? "Accepted by user/manager",
          executionId,
          executedAt: now,
        },
      });

      return this.mapToDto(updated);
    }

    // 3. REJECT Action
    const now = new Date();
    const updated = await (prisma as any).dealNbaProposal.update({
      where: { id: proposal.id },
      data: {
        status: "REJECTED",
        decidedById: userId,
        decidedAt: now,
        decisionNotes: input.notes ?? "Rejected by user/manager",
      },
    });

    return this.mapToDto(updated);
  }

  private static mapToDto(record: any): NbaProposalDto {
    return {
      id: record.id,
      dealId: record.dealId,
      actionType: record.actionType,
      title: record.title,
      rationale: record.rationale,
      evidenceReferences: (record.evidenceReferences as EvidenceReference[]) || [],
      priority: record.priority,
      status: record.status,
      suggestedPayload: (record.suggestedPayload as Record<string, any>) || {},
      decisionNotes: record.decisionNotes,
      decidedById: record.decidedById,
      decidedAt: record.decidedAt,
      executionId: record.executionId,
      executedAt: record.executedAt,
      createdAt: record.createdAt,
    };
  }
}

