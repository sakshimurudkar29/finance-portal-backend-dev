import { z } from "zod";

export const Customer360InsightSchema = z.object({
  insightId: z.string().describe("Unique identifier for the insight"),
  type: z.string().describe("Type of insight, e.g., RISK, OPPORTUNITY, CHURN_WARNING"),
  text: z.string().describe("The text content of the insight"),
  confidence: z.number().min(0).max(1).describe("Confidence score of the insight between 0.0 and 1.0"),
  evidenceIds: z.array(z.string()).describe("List of timeline event IDs or graph node IDs used as evidence"),
  generatedAt: z.string().datetime().describe("ISO datetime string of when this insight was generated")
});

export type Customer360InsightDTO = z.infer<typeof Customer360InsightSchema>;

export const Customer360InsightsResponseSchema = z.object({
  insights: z.array(Customer360InsightSchema),
  metadata: z.object({
    promptVersion: z.string(),
    latencyMs: z.number()
  })
});

export type Customer360InsightsResponse = z.infer<typeof Customer360InsightsResponseSchema>;
