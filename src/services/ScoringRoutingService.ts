import { Rep, RoutingOutput, ScoringOutput } from "../validators/scoringRouting.validator";
import { leadScoringEngine } from "./lead/leadScoringEngine.service";
import { leadRoutingEngine } from "./lead/leadRoutingEngine.service";

export { Rep };

export class ScoringService {
  async scoreLead(leadData: { id: string; organizationId?: string | null; userId?: string | null }): Promise<ScoringOutput> {
    return leadScoringEngine.scoreLead({
      leadId: leadData.id,
      organizationId: leadData.organizationId,
      userId: leadData.userId,
    });
  }

  async getLeadScore(organizationId: string, leadId: string): Promise<ScoringOutput> {
    return leadScoringEngine.getLeadScore(organizationId, leadId);
  }
}

export class RoutingService {
  async routeLead(
    leadData: { id: string; organizationId?: string | null; userId?: string | null },
    availableReps?: Rep[]
  ): Promise<RoutingOutput> {
    return leadRoutingEngine.routeLead(
      {
        leadId: leadData.id,
        organizationId: leadData.organizationId,
        userId: leadData.userId,
      },
      availableReps
    );
  }

  async getLeadRoutingStatus(organizationId: string, leadId: string) {
    return leadRoutingEngine.getLeadRoutingStatus(organizationId, leadId);
  }
}

export const scoringService = new ScoringService();
export const routingService = new RoutingService();
