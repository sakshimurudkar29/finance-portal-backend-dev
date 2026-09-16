import { z } from 'zod';

export const ScoringOutputSchema = z.object({
  score: z.number().min(0).max(100),
  confidence: z.number().min(0).max(100),
  scoringReasons: z.array(z.string())
});

export const RoutingOutputSchema = z.object({
  assignedOwnerId: z.string(),
  routingRuleMatched: z.string(),
  auditTrail: z.array(z.string())
});
