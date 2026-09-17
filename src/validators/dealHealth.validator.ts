import { z } from "zod";

export const riskSeveritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);

export const riskTypeSchema = z.enum([
  "INACTIVITY",
  "MISSING_DECISION_MAKER",
  "WEAK_ENGAGEMENT",
  "PRICING_ISSUE",
  "COMPETITOR_INVOLVEMENT",
  "LEGAL_PROCUREMENT_DELAY",
]);

export const queryRisksSchema = z.object({
  dealId: z.string().optional(),
  riskType: z.string().optional(),
  severity: riskSeveritySchema.optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
  from: z.string().datetime({ offset: true }).optional().or(z.string().datetime().optional()),
  to: z.string().datetime({ offset: true }).optional().or(z.string().datetime().optional()),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const resolveRiskSchema = z.object({
  resolutionNotes: z.string().trim().max(1000).optional().nullable(),
});

export const updateDetectorConfigSchema = z.object({
  isEnabled: z.boolean().optional(),
  severity: riskSeveritySchema.optional(),
  parameters: z.record(z.any()).optional(),
});

export const recalculateHealthSchema = z.object({
  force: z.boolean().optional().default(false),
  asOfDate: z.string().datetime().optional(),
});

export type QueryRisksInput = z.infer<typeof queryRisksSchema>;
export type ResolveRiskInput = z.infer<typeof resolveRiskSchema>;
export type UpdateDetectorConfigInput = z.infer<typeof updateDetectorConfigSchema>;
export type RecalculateHealthInput = z.infer<typeof recalculateHealthSchema>;

