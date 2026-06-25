import { Lead, Deal, LeadActivity } from "@prisma/client";

// Stage-based win probability mapping.
// Not a real ML model — a transparent, explainable heuristic,
// same philosophy as the existing recommendationService.ts.
const STAGE_WIN_PROBABILITY: Record<string, number> = {
  NEW: 0.1,
  QUALIFIED: 0.3,
  PROPOSAL: 0.5,
  NEGOTIATION: 0.8,
  WON: 1.0,
  LOST: 0.0,
};

export function getDealWinProbability(stage: string): number {
  return STAGE_WIN_PROBABILITY[stage] ?? 0.2;
}

type LeadWithActivities = Lead & { activities: LeadActivity[] };

export function getLeadsNeedingFollowUp(
  leads: LeadWithActivities[],
  daysThreshold = 7
) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - daysThreshold);

  return leads
    .filter((lead) => {
      if (lead.status === "WON" || lead.status === "LOST") return false;

      const lastActivityDate =
        lead.activities[0]?.createdAt ?? lead.createdAt;

      return lastActivityDate < cutoff;
    })
    .map((lead) => {
      const lastActivityDate =
        lead.activities[0]?.createdAt ?? lead.createdAt;
      const daysSinceLastContact = Math.floor(
        (Date.now() - lastActivityDate.getTime()) / (1000 * 60 * 60 * 24)
      );

      return {
        id: lead.id,
        name: lead.name,
        status: lead.status,
        daysSinceLastContact,
      };
    });
}

export function getDealInsights(deals: Deal[]) {
  return deals
    .filter((deal) => deal.stage !== "WON" && deal.stage !== "LOST")
    .map((deal) => ({
      id: deal.id,
      name: deal.name,
      stage: deal.stage,
      amount: deal.amount,
      currency: deal.currency,
      winProbability: getDealWinProbability(deal.stage),
    }));
}