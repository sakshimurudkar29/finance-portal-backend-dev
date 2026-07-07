import { ActivityEntityType } from "@prisma/client";
import { z } from "zod";

export const createActivitySchema = z.object({
  entityType: z.nativeEnum(ActivityEntityType),

  entityId: z
    .string()
    .trim()
    .min(1),

  type: z
    .string()
    .trim()
    .min(1)
    .max(100),

  message: z
    .string()
    .trim()
    .min(1)
    .max(1000),

  metadata: z
    .record(z.string(), z.any())
    .optional(),
});

export const activityTimelineSchema = z.object({
  entityType: z.nativeEnum(ActivityEntityType),

  entityId: z
    .string()
    .trim()
    .min(1),

  cursor: z
    .string()
    .trim()
    .optional(),

  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20),

  types: z
    .string()
    .trim()
    .transform((value) =>
      value
        .split(",")
        .map((v) => v.trim().toUpperCase())
        .filter(Boolean)
    )
    .optional(),
});

export type CreateActivityInput =
  z.infer<typeof createActivitySchema>;

export type ActivityTimelineInput =
  z.infer<typeof activityTimelineSchema>;