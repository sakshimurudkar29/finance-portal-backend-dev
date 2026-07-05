import { z } from "zod";

const cuidSchema = z
  .string()
  .trim()
  .min(1, "ID is required.");

export const listDuplicateContactSchema =
  z.object({
    search: z
      .string()
      .trim()
      .optional(),

    limit: z.coerce
      .number()
      .int()
      .positive()
      .max(500)
      .default(100),
  });

export const mergeContactSchema = z
  .object({
    primaryContactId:
      cuidSchema,

    duplicateContactId:
      cuidSchema,
  })
  .superRefine((value, ctx) => {
    if (
      value.primaryContactId ===
      value.duplicateContactId
    ) {
      ctx.addIssue({
        code:
          z.ZodIssueCode.custom,
        path: [
          "duplicateContactId",
        ],
        message:
          "Primary and duplicate contact cannot be the same.",
      });
    }
  });

export type ListDuplicateContactInput =
  z.infer<
    typeof listDuplicateContactSchema
  >;

export type MergeContactInput =
  z.infer<
    typeof mergeContactSchema
  >;