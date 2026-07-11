import { DealStage, LeadStatus } from "@prisma/client";
import { z } from "zod";

export const bulkAssignSchema = z.object({
  ids: z
    .array(
      z.string().trim().min(1)
    )
    .min(1)
    .max(500),

  assignedToId: z
    .string()
    .trim()
    .min(1),
});

export const bulkDeleteSchema = z.object({
  ids: z
    .array(
      z.string().trim().min(1)
    )
    .min(1)
    .max(500),
});

export const bulkLeadUpdateSchema = z.object({
  ids: z
    .array(
      z.string().trim().min(1)
    )
    .min(1)
    .max(500),

  data: z.object({
    status: z
      .nativeEnum(LeadStatus)
      .optional(),

    assignedToId: z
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

    company: z
      .string()
      .trim()
      .optional()
      .nullable(),
  }),
});

export const bulkDealUpdateSchema = z.object({
  ids: z
    .array(
      z.string().trim().min(1)
    )
    .min(1)
    .max(500),

  data: z.object({
    stage: z
      .nativeEnum(DealStage)
      .optional(),

    assignedToId: z
      .string()
      .trim()
      .optional()
      .nullable(),

    contactId: z
      .string()
      .trim()
      .optional()
      .nullable(),

    companyId: z
      .string()
      .trim()
      .optional()
      .nullable(),
  }),
});

export const bulkContactUpdateSchema = z.object({
  ids: z
    .array(
      z.string().trim().min(1)
    )
    .min(1)
    .max(500),

  data: z.object({
    companyId: z
      .string()
      .trim()
      .optional()
      .nullable(),
  }),
});

export const bulkCompanyUpdateSchema = z.object({
  ids: z
    .array(
      z.string().trim().min(1)
    )
    .min(1)
    .max(500),

  data: z.object({
    industry: z
      .string()
      .trim()
      .optional()
      .nullable(),

    website: z
      .string()
      .trim()
      .url()
      .optional()
      .nullable(),
  }),
});

export type BulkAssignInput =
  z.infer<typeof bulkAssignSchema>;

export type BulkDeleteInput =
  z.infer<typeof bulkDeleteSchema>;

export type BulkLeadUpdateInput =
  z.infer<typeof bulkLeadUpdateSchema>;

export type BulkDealUpdateInput =
  z.infer<typeof bulkDealUpdateSchema>;

export type BulkContactUpdateInput =
  z.infer<typeof bulkContactUpdateSchema>;

export type BulkCompanyUpdateInput =
  z.infer<typeof bulkCompanyUpdateSchema>;