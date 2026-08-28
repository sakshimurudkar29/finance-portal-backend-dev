import { z } from 'zod';

export const meetingPrepSchema = z.object({
  accountSummary: z.string().describe("Overview of the account based strictly on context"),
  openDeals: z.array(z.object({
    dealName: z.string(),
    amount: z.number().nullable(),
    stage: z.string(),
    evidenceIds: z.array(z.string()).describe("Citations linking claims back to CRM data")
  })).default([]),
  risks: z.array(z.object({
    type: z.string(),
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
    description: z.string(),
    evidenceIds: z.array(z.string())
  })).default([]),
  stakeholders: z.array(z.object({
    name: z.string(),
    role: z.string(),
    sentiment: z.enum(["POSITIVE", "NEUTRAL", "NEGATIVE", "UNKNOWN"]),
    evidenceIds: z.array(z.string())
  })).default([]),
  lastCommitments: z.array(z.object({
    description: z.string(),
    owner: z.string().nullable(),
    status: z.enum(["PENDING", "COMPLETED", "OVERDUE", "UNKNOWN"]),
    evidenceIds: z.array(z.string())
  })).default([]),
  suggestedAgenda: z.array(z.object({
    topic: z.string(),
    durationMins: z.number(),
    rationale: z.string()
  })).default([]),
  evidenceMapping: z.record(z.string(), z.string()).optional().describe("Map of evidenceIds used in the response to their source text or description.")
});

export type MeetingPrepResponse = z.infer<typeof meetingPrepSchema> & {
  metadata?: {
    promptVersion: string;
    latencyMs: number;
    missingDataMarked: boolean;
  };
};
