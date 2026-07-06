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

export type CreateActivityInput =
  z.infer<typeof createActivitySchema>;