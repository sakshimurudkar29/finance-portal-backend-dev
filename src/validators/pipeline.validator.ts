import { z } from "zod";

export const criterionOperatorSchema = z.enum([
  "EQUALS",
  "NOT_EQUALS",
  "GREATER_THAN",
  "LESS_THAN",
  "GREATER_THAN_OR_EQUAL",
  "LESS_THAN_OR_EQUAL",
  "CONTAINS",
  "IN",
  "IS_SET",
  "IS_NOT_SET",
]);

export const stageCriterionSchema = z.object({
  field: z.string().min(1, "Criterion field is required"),
  operator: criterionOperatorSchema.default("EQUALS"),
  value: z.any().optional(),
  description: z.string().optional(),
});

export const stageValidationRuleSchema = z.object({
  ruleType: z.string().min(1, "Rule type is required"),
  field: z.string().optional(),
  params: z.record(z.any()).optional(),
  errorMessage: z.string().min(1, "Error message is required"),
});

export const createStageInputSchema = z.object({
  name: z.string().trim().min(1, "Stage name is required").max(100),
  description: z.string().trim().max(500).optional().nullable(),
  order: z.number().int().min(1, "Stage order must be a positive integer").optional(),
  requiredFields: z.array(z.string().trim().min(1)).optional().default([]),
  entryCriteria: z.array(stageCriterionSchema).optional().default([]),
  exitCriteria: z.array(stageCriterionSchema).optional().default([]),
  validationRules: z.array(stageValidationRuleSchema).optional().default([]),
  isActive: z.boolean().optional().default(true),
});

export const updateStageInputSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  order: z.number().int().min(1).optional(),
  requiredFields: z.array(z.string().trim().min(1)).optional(),
  entryCriteria: z.array(stageCriterionSchema).optional(),
  exitCriteria: z.array(stageCriterionSchema).optional(),
  validationRules: z.array(stageValidationRuleSchema).optional(),
  isActive: z.boolean().optional(),
});

export const createPipelineSchema = z.object({
  name: z.string().trim().min(1, "Pipeline name is required").max(100),
  description: z.string().trim().max(500).optional().nullable(),
  product: z.string().trim().max(100).optional().nullable(),
  region: z.string().trim().max(100).optional().nullable(),
  businessUnit: z.string().trim().max(100).optional().nullable(),
  salesMotion: z.string().trim().max(100).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  stages: z.array(createStageInputSchema).optional().default([]),
});

export const updatePipelineSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  product: z.string().trim().max(100).optional().nullable(),
  region: z.string().trim().max(100).optional().nullable(),
  businessUnit: z.string().trim().max(100).optional().nullable(),
  salesMotion: z.string().trim().max(100).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const queryPipelineSchema = z.object({
  product: z.string().optional(),
  region: z.string().optional(),
  businessUnit: z.string().optional(),
  salesMotion: z.string().optional(),
  isActive: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => (val === undefined ? undefined : val === "true")),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const stageOrderItemSchema = z.object({
  stageId: z.string().min(1, "Stage ID is required"),
  order: z.number().int().min(1, "Stage position must be >= 1"),
});

export const reorderStagesSchema = z
  .object({
    stageOrders: z.array(stageOrderItemSchema).optional(),
    stageIds: z.array(z.string().min(1)).optional(),
  })
  .refine(
    (data) => (data.stageOrders && data.stageOrders.length > 0) || (data.stageIds && data.stageIds.length > 0),
    {
      message: "Either stageOrders (array of { stageId, order }) or stageIds (ordered array of IDs) must be provided",
    }
  );

export type CreatePipelineInput = z.infer<typeof createPipelineSchema>;
export type UpdatePipelineInput = z.infer<typeof updatePipelineSchema>;
export type QueryPipelineInput = z.infer<typeof queryPipelineSchema>;
export type CreateStageInput = z.infer<typeof createStageInputSchema>;
export type UpdateStageInput = z.infer<typeof updateStageInputSchema>;
export type ReorderStagesInput = z.infer<typeof reorderStagesSchema>;

