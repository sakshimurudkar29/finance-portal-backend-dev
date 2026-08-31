import { z } from 'zod';

export const crmUpdateProposalSchema = z.object({
  proposals: z.array(
    z.object({
      targetEntityType: z.enum(['CUSTOMER', 'DEAL', 'CONTACT', 'COMPANY', 'TASK']),
      targetEntityId: z.string().describe("The ID of the target entity if available in the context."),
      fieldChanges: z.record(z.any()).describe("A map of field names to the proposed changes (e.g. { budget: 10000 })."),
      riskLevel: z.enum(['LOW', 'MEDIUM', 'HIGH']).describe("LOW for minor uncontroversial updates, MEDIUM for significant changes like budget, HIGH for destructive or high-impact changes."),
      rationale: z.string().describe("A brief explanation of why this update is proposed based on the transcript."),
      evidenceExtracts: z.array(z.string()).describe("Direct quotes from the transcript supporting this update.")
    })
  )
});

export type CrmUpdateProposalExtraction = z.infer<typeof crmUpdateProposalSchema>;
