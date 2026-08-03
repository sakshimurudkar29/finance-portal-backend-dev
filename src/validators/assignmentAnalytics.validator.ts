import { LeadAssignmentStrategy } from "@prisma/client";
import { z } from "zod";

export const assignmentAnalyticsQuerySchema = z.object({
  from: z
    .coerce
    .date()
    .optional(),

  to: z
    .coerce
    .date()
    .optional(),

  startDate: z
    .coerce
    .date()
    .optional(),

  endDate: z
    .coerce
    .date()
    .optional(),

  userId: z
    .string()
    .trim()
    .optional(),

  assigneeId: z
    .string()
    .trim()
    .optional(),

  strategy: z
    .nativeEnum(
      LeadAssignmentStrategy
    )
    .optional(),

  groupBy: z
    .enum([
      "DAY",
      "WEEK",
      "MONTH",
      "USER",
      "STRATEGY",
    ])
    .default("DAY"),
})
.transform((value) => ({
  from:
    value.from ??
    value.startDate,

  to:
    value.to ??
    value.endDate,

  userId:
    value.userId ??
    value.assigneeId,

  strategy:
    value.strategy,

  groupBy:
    value.groupBy,
}));

export type AssignmentAnalyticsQueryInput =
  z.infer<
    typeof assignmentAnalyticsQuerySchema
  >;