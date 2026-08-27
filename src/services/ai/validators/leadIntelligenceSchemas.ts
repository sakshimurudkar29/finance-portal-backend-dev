import { z } from 'zod';

export const ANALYSIS_VERSION = "1.0.0";

// Intent Schema
export const intentSchema = z.object({
  score: z.number().min(0).max(1).describe("Buying intent score from 0.0 to 1.0"),
  level: z.enum(["LOW", "MEDIUM", "HIGH", "VERY_HIGH"]),
  signals: z.array(z.string()).describe("List of buying signals extracted from text"),
  evidence: z.string().optional().describe("Source text evidence"),
  confidence: z.coerce.number().min(0).max(1),
});

// Risk Schema
export const riskSchema = z.object({
  type: z.enum(["BUDGET_CONCERN", "TIMELINE_RISK", "COMPETITOR_THREAT", "INACTIVITY", "OTHER"]),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  evidence: z.string().describe("Source text evidence of the risk"),
  confidence: z.coerce.number().min(0).max(1),
});

// Timeline Schema
export const timelineSchema = z.object({
  isoDate: z.string().optional().describe("Explicit ISO date if mentioned"),
  relativePeriod: z.string().optional().describe("Quarter or relative period like 'Next 3 months'"),
  evidence: z.string(),
  confidence: z.coerce.number().min(0).max(1),
});

// Budget Schema
export const budgetSchema = z.object({
  amount: z.number().nullable(),
  currency: z.string().default("INR"),
  minRange: z.number().nullable(),
  maxRange: z.number().nullable(),
  evidence: z.string(),
  confidence: z.coerce.number().min(0).max(1),
});

// Decision Maker Schema
export const decisionMakerSchema = z.object({
  authority: z.enum(["INFLUENCER", "DECISION_MAKER", "BUDGET_HOLDER", "UNKNOWN"]),
  evidence: z.string(),
  confidence: z.coerce.number().min(0).max(1),
});

// Competitor Schema
export const competitorSchema = z.object({
  name: z.string(),
  impact: z.enum(["POSITIVE", "NEUTRAL", "NEGATIVE", "BLOCKING"]),
  context: z.string(),
  confidence: z.coerce.number().min(0).max(1),
});

// Requirement Schema
export const requirementSchema = z.object({
  requirement: z.string(),
  status: z.enum(["MENTIONED", "CONFIRMED", "BLOCKER"]),
  evidence: z.string(),
  confidence: z.coerce.number().min(0).max(1),
});

// NBA (Next Best Action) Schema
export const nbaSchema = z.object({
  actionType: z.string(),
  specificMessage: z.string().describe("Concrete message, e.g. 'call about pricing concern'"),
  reason: z.string().describe("Evidence grounded reason"),
  confidence: z.coerce.number().min(0).max(1),
});

// Full Intelligence Contract Schema
export const leadIntelligenceContractSchema = z.object({
  analysisVersion: z.literal(ANALYSIS_VERSION),
  modelVersion: z.string().optional(),
  promptVersion: z.string().optional(),
  
  intent: intentSchema.optional(),
  risks: z.array(riskSchema).default([]),
  timeline: timelineSchema.optional(),
  budget: budgetSchema.optional(),
  decisionMaker: decisionMakerSchema.optional(),
  competitors: z.array(competitorSchema).default([]),
  requirements: z.array(requirementSchema).default([]),
  nextBestAction: nbaSchema.optional(),
  
  lastUpdated: z.string().datetime(),
});

// Export TypeScript Types derived from Zod
export type IntentExtraction = z.infer<typeof intentSchema>;
export type RiskExtraction = z.infer<typeof riskSchema>;
export type TimelineExtraction = z.infer<typeof timelineSchema>;
export type BudgetExtraction = z.infer<typeof budgetSchema>;
export type DecisionMakerExtraction = z.infer<typeof decisionMakerSchema>;
export type CompetitorExtraction = z.infer<typeof competitorSchema>;
export type RequirementExtraction = z.infer<typeof requirementSchema>;
export type NBAExtraction = z.infer<typeof nbaSchema>;
export type LeadIntelligenceContract = z.infer<typeof leadIntelligenceContractSchema>;
