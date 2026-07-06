import { LeadStatus } from "@prisma/client";
import { z } from "zod";

/**
 * --------------------------------------------------
 * Create Lead
 * --------------------------------------------------
 */
export const createLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Lead name is required."),

  phone: z
    .string()
    .trim()
    .optional()
    .nullable(),

  email: z
    .string()
    .trim()
    .email("Invalid email address.")
    .optional()
    .nullable(),

  company: z
    .string()
    .trim()
    .optional()
    .nullable(),

  city: z
    .string()
    .trim()
    .optional()
    .nullable(),

  source: z
    .string()
    .trim()
    .optional()
    .nullable(),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  assignedToId: z
    .string()
    .trim()
    .optional()
    .nullable(),

  tags: z
    .array(
      z.string().trim().min(1)
    )
    .default([]),

  note: z
    .string()
    .trim()
    .optional()
    .nullable(),
});

/**
 * --------------------------------------------------
 * List Leads
 * --------------------------------------------------
 */
export const listLeadSchema = z.object({
  cursor: z.string().optional(),

  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  city: z.string().trim().optional(),

  source: z.string().trim().optional(),

  assignedToId: z.string().trim().optional(),

  q: z.string().trim().optional(),

  tags: z.string().trim().optional(),

  createdFrom: z.string().optional(),

  createdTo: z.string().optional(),
});

/**
 * --------------------------------------------------
 * Update Lead
 * --------------------------------------------------
 */
export const updateLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .optional(),

  phone: z
    .string()
    .trim()
    .optional()
    .nullable(),

  email: z
    .string()
    .trim()
    .email("Invalid email address.")
    .optional()
    .nullable(),

  company: z
    .string()
    .trim()
    .optional()
    .nullable(),

  city: z
    .string()
    .trim()
    .optional()
    .nullable(),

  source: z
    .string()
    .trim()
    .optional()
    .nullable(),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  assignedToId: z
    .string()
    .trim()
    .optional()
    .nullable(),

  tags: z
    .array(
      z.string().trim().min(1)
    )
    .optional(),
});

/**
 * --------------------------------------------------
 * Assign Lead
 * --------------------------------------------------
 */
export const assignLeadSchema = z.object({
  assignedToId: z
    .string()
    .trim()
    .min(1),
});

/**
 * --------------------------------------------------
 * Lead Note
 * --------------------------------------------------
 */
export const leadNoteSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1),
});

export const getLeadScoreSchema = z.object({
  leadId: z
    .string()
    .trim()
    .min(1),
});

export const updateLeadScoreConfigSchema = z.object({
  sourceWeights: z
    .record(z.string(), z.coerce.number().int().min(0))
    .optional(),

  statusWeights: z
    .record(z.string(), z.coerce.number().int())
    .optional(),

  emailWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  callWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  meetingWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  assignedWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  newLeadWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  agingPenaltyPerDay: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),
});

export const deleteLeadSchema = z.object({
  leadId: z
    .string()
    .trim()
    .min(1),
});

/**
 * --------------------------------------------------
 * Exported Types
 * --------------------------------------------------
 */
export type DeleteLeadInput =
  z.infer<typeof deleteLeadSchema>;
  
export type GetLeadScoreInput =
  z.infer<typeof getLeadScoreSchema>;

export type UpdateLeadScoreConfigInput =
  z.infer<typeof updateLeadScoreConfigSchema>;
  
export type CreateLeadInput =
  z.infer<typeof createLeadSchema>;

export type ListLeadInput =
  z.infer<typeof listLeadSchema>;

export type UpdateLeadInput =
  z.infer<typeof updateLeadSchema>;

export type AssignLeadInput =
  z.infer<typeof assignLeadSchema>;

export type LeadNoteInput =
  z.infer<typeof leadNoteSchema>;