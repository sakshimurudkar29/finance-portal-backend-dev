import { z } from "zod";

export const assignmentAnalyticsQuerySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  userId: z.string().cuid().optional(),
  strategy: z
    .enum([
      "ROUND_ROBIN",
      "EQUAL_DISTRIBUTION",
      "COUNTRY",
      "LANGUAGE",
      "PIN_CODE",
    ])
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
});

export type AssignmentAnalyticsQueryInput = z.infer<
  typeof assignmentAnalyticsQuerySchema
>;