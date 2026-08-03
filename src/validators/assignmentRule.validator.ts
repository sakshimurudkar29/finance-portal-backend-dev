import {
  LeadAssignmentRuleStatus,
  LeadAssignmentStrategy,
} from "@prisma/client";
import { z } from "zod";

export const createAssignmentRuleSchema = z.object({
  name: z.string().trim().min(1),

  strategy: z.nativeEnum(LeadAssignmentStrategy),

  priority: z.coerce.number().int().min(1),

  status: z
    .nativeEnum(LeadAssignmentRuleStatus)
    .optional()
    .default(LeadAssignmentRuleStatus.ACTIVE),

  territories: z.array(z.string().trim().min(1)).default([]),

  products: z.array(z.string().trim().min(1)).default([]),

  cities: z.array(z.string().trim().min(1)).default([]),

  states: z.array(z.string().trim().min(1)).default([]),

  countries: z.array(z.string().trim().min(1)).default([]),

  languages: z.array(z.string().trim().min(1)).default([]),

  pinCodes: z.array(z.string().trim().min(1)).default([]),

  minBudget: z.coerce
    .number()
    .nonnegative()
    .optional()
    .nullable(),

  maxBudget: z.coerce
    .number()
    .nonnegative()
    .optional()
    .nullable(),

  assigneeIds: z
    .array(z.string().trim().min(1))
    .min(1),
});

export const updateAssignmentRuleSchema =
  createAssignmentRuleSchema.partial();

export const listAssignmentRuleSchema = z.object({
  status: z
    .nativeEnum(LeadAssignmentRuleStatus)
    .optional(),

  strategy: z
    .nativeEnum(LeadAssignmentStrategy)
    .optional(),
});

export const assignmentRuleIdParamsSchema = z.object({
  id: z.string().trim().min(1),
});

export type CreateAssignmentRuleInput =
  z.infer<typeof createAssignmentRuleSchema>;

export type UpdateAssignmentRuleInput =
  z.infer<typeof updateAssignmentRuleSchema>;

export type ListAssignmentRuleInput =
  z.infer<typeof listAssignmentRuleSchema>;

export type AssignmentRuleIdParams =
  z.infer<typeof assignmentRuleIdParamsSchema>;