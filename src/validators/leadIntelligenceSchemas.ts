import { z } from 'zod';

// Base schema for field extraction that includes a confidence score
const withConfidence = <T extends z.ZodTypeAny>(schema: T) => z.object({
  value: schema,
  confidence: z.number().min(0).max(100).describe('Confidence score from 0 to 100'),
});

// Zod schemas for all AI outputs as requested in AI_Pipeline_Plan.md
export const leadIntelligenceSchema = z.object({
  analysisVersion: z.literal('1.0.0').describe('Schema version. Breaking changes require version bump.'),
  
  intent: withConfidence(z.enum(['HIGH', 'MEDIUM', 'LOW', 'UNKNOWN'])).optional(),
  
  risk: withConfidence(z.enum(['LOW', 'MEDIUM', 'HIGH'])).optional().describe('Risk assessment for closing the deal'),
  
  timeline: withConfidence(z.object({
    timeframe: z.string().nullable(),
    isUrgent: z.boolean().nullable()
  })).optional(),
  
  budget: withConfidence(z.object({
    amount: z.number().nullable(),
    currency: z.string().nullable(),
    isApproved: z.boolean().nullable()
  })).optional(),
  
  decisionMaker: withConfidence(z.object({
    name: z.string().nullable(),
    role: z.string().nullable(),
    isConfirmed: z.boolean().nullable()
  })).optional(),
  
  competitor: withConfidence(z.array(z.string())).optional().describe('List of known competitors'),
  
  requirement: withConfidence(z.array(z.string())).optional().describe('List of key requirements from the lead'),

  // Overall lead summary
  summary: z.string().describe('Overall summary of the lead intelligence extraction.'),
});

export type LeadIntelligenceData = z.infer<typeof leadIntelligenceSchema>;
