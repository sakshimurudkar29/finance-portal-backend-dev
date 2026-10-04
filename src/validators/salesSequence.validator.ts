import { z } from "zod";

export const sequenceStatusSchema = z.enum(["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"]);

export const sequenceStepTypeSchema = z.enum([
  "SEND_EMAIL",
  "EMAIL",
  "SEND_WHATSAPP",
  "WHATSAPP",
  "CALL_TASK",
  "CALL",
  "TASK",
  "WAIT_DELAY",
  "WAIT",
  "LINKEDIN",
  "WAIT_CONDITION",
  "BRANCH_CONDITION",
  "CUSTOM_ACTION",
]);

export const sequenceEnrollmentStatusSchema = z.enum([
  "ACTIVE",
  "PAUSED",
  "COMPLETED",
  "TERMINATED_REPLY",
  "TERMINATED_OPT_OUT",
  "TERMINATED_CONVERTED",
  "CANCELLED",
  "FAILED",
]);

export const sequenceExitCriteriaSchema = z.object({
  stopOnReply: z.boolean().default(true),
  stopOnOptOut: z.boolean().default(true),
  stopOnConversion: z.boolean().default(true),
});

export const sequenceStepInputSchema = z.object({
  stepOrder: z.number().int().min(1, "stepOrder must be >= 1"),
  stepType: sequenceStepTypeSchema,
  name: z.string().optional(),
  config: z.record(z.any()).default({}),
});

export const createSequenceSchema = z.object({
  name: z.string().min(1, "Sequence name is required"),
  description: z.string().optional(),
  exitCriteria: sequenceExitCriteriaSchema.optional().default({
    stopOnReply: true,
    stopOnOptOut: true,
    stopOnConversion: true,
  }),
  steps: z.array(sequenceStepInputSchema).min(1, "Sequence must have at least one step"),
});

export const updateSequenceSchema = z.object({
  name: z.string().min(1).optional(),
  description: z.string().optional(),
  exitCriteria: sequenceExitCriteriaSchema.optional(),
  steps: z.array(sequenceStepInputSchema).optional(),
});

export const enrollTargetSchema = z.object({
  targetEntityType: z.enum(["CUSTOMER", "CONTACT", "LEAD"]),
  targetEntityId: z.string().min(1, "targetEntityId is required"),
  metadata: z.record(z.any()).optional(),
});

export const sequenceFilterSchema = z.object({
  status: sequenceStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export const enrollmentFilterSchema = z.object({
  sequenceId: z.string().optional(),
  targetEntityType: z.string().optional(),
  targetEntityId: z.string().optional(),
  status: sequenceEnrollmentStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
