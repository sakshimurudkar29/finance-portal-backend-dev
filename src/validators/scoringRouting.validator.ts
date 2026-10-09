import { z } from "zod";

export const ScoringFactorSchema = z.object({
  factorKey: z.string(),
  name: z.string(),
  weight: z.number(),
  rawValue: z.any().optional(),
  contribution: z.number(),
  maxScore: z.number(),
  explanation: z.string().optional(),
});

export const CalibrationMetadataSchema = z.object({
  method: z.string(),
  version: z.string(),
  rawScore: z.number().optional(),
  calibratedScore: z.number().optional(),
  bounds: z
    .object({
      min: z.number(),
      max: z.number(),
    })
    .optional(),
  calibratedAt: z.string().optional(),
});

export const ScoringOutputSchema = z
  .object({
    score: z.number().min(0).max(100),
    confidence: z.number().min(0).max(100),
    scoringReasons: z.array(z.string()),
    rawScore: z.number().optional(),
    calibratedScore: z.number().min(0).max(100).optional(),
    qualificationStatus: z
      .enum(["QUALIFIED", "UNQUALIFIED", "REVIEW_NEEDED"])
      .optional(),
    factors: z.array(ScoringFactorSchema).optional(),
    calibration: CalibrationMetadataSchema.optional(),
    snapshotId: z.string().optional(),
    leadId: z.string().optional(),
    scoredAt: z.string().optional(),
  })
  .passthrough();

export type ScoringOutput = z.infer<typeof ScoringOutputSchema>;

export const RepSchema = z.object({
  id: z.string(),
  name: z.string(),
  capacity: z.number(),
  skills: z.array(z.string()).optional(),
  territories: z.array(z.string()).optional(),
});

export type Rep = z.infer<typeof RepSchema>;

export const RoutingInputSchema = z.object({
  reps: z.array(RepSchema).optional(),
});

export const RoutingOutputSchema = z
  .object({
    assignedOwnerId: z.string(),
    routingRuleMatched: z.string(),
    auditTrail: z.array(z.string()),
    assignedToName: z.string().optional(),
    assignmentRuleId: z.string().optional(),
    strategy: z.string().optional(),
    leadId: z.string().optional(),
    routedAt: z.string().optional(),
  })
  .passthrough();

export type RoutingOutput = z.infer<typeof RoutingOutputSchema>;
