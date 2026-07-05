import { z } from "zod";

/**
 * Duplicate Validators
 */

const cuidSchema = z
  .string()
  .trim()
  .min(1, "ID is required.");

/**
 * GET /leads/duplicates
 */
export const listDuplicateLeadSchema = z.object({
  search: z
    .string()
    .trim()
    .min(2)
    .optional(),

  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(500)
    .default(100),
});

/**
 * POST /leads/merge
 */
export const mergeLeadSchema = z
  .object({
    primaryLeadId: cuidSchema,

    duplicateLeadId: cuidSchema,
  })
  .superRefine((value, ctx) => {
    if (
      value.primaryLeadId ===
      value.duplicateLeadId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["duplicateLeadId"],
        message:
          "Primary and duplicate lead cannot be the same.",
      });
    }
  });

/**
 * GET /contacts/duplicates
 */
export const listDuplicateContactSchema =
  z.object({
    search: z
      .string()
      .trim()
      .min(2)
      .optional(),

    limit: z.coerce
      .number()
      .int()
      .positive()
      .max(500)
      .default(100),
  });

/**
 * POST /contacts/merge
 */
export const mergeContactSchema = z
  .object({
    primaryContactId: cuidSchema,

    duplicateContactId: cuidSchema,
  })
  .superRefine((value, ctx) => {
    if (
      value.primaryContactId ===
      value.duplicateContactId
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["duplicateContactId"],
        message:
          "Primary and duplicate contact cannot be the same.",
      });
    }
  });

export type ListDuplicateLeadInput =
  z.infer<typeof listDuplicateLeadSchema>;

export type MergeLeadInput =
  z.infer<typeof mergeLeadSchema>;

export type ListDuplicateContactInput =
  z.infer<typeof listDuplicateContactSchema>;

export type MergeContactInput =
  z.infer<typeof mergeContactSchema>;