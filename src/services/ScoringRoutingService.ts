import { ScoringOutputSchema, RoutingOutputSchema } from '../validators/scoringRouting.validator';
import { logger } from '../shared/logger';
import { AppError, ErrorCode } from '../shared/error';

export class ScoringService {
  async scoreLead(leadData: any) {
    try {
      logger.info(`Scoring lead: ${leadData.id}`);
      // Mock scoring logic for microsurgery scope
      const rawScore = {
        score: 85,
        confidence: 90,
        scoringReasons: ['High budget', 'Decision maker identified']
      };
      
      const validated = ScoringOutputSchema.parse(rawScore);
      return validated;
    } catch (error: any) {
      logger.error(`Scoring failed: ${error.message}`);
      throw new AppError(ErrorCode.INTERNAL_ERROR, 'Scoring failed', 500);
    }
  }
}

export interface Rep {
  id: string;
  name: string;
  capacity: number;
}

export class RoutingService {
  async routeLead(leadData: any, availableReps: Rep[]) {
    logger.info(`Routing lead: ${leadData.id}`);
    
    const available = availableReps.filter(rep => rep.capacity > 0);
    
    if (available.length === 0) {
      logger.warn(`No capacity available for lead: ${leadData.id}`);
      throw new AppError(ErrorCode.SERVICE_UNAVAILABLE, "No capacity available", 503);
    }
    
    // Deterministic load-aware assignment (pick the one with most capacity)
    const assignedRep = available.sort((a, b) => b.capacity - a.capacity)[0];
    
    const rawRouting = {
      assignedOwnerId: assignedRep.id,
      routingRuleMatched: 'Highest Capacity Rule',
      auditTrail: [
        `Lead ${leadData.id} entered routing engine`,
        `Checked ${availableReps.length} reps for capacity`,
        `Assigned to ${assignedRep.id} due to highest capacity (${assignedRep.capacity})`
      ]
    };
    
    const validated = RoutingOutputSchema.parse(rawRouting);
    return validated;
  }
}
