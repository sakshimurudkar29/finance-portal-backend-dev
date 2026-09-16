import { z } from 'zod';

export const AIQualificationSchema = z.object({
  fitScore: z.number(),
  intentLevel: z.string(),
  timing: z.string(),
  riskFactors: z.array(z.string()),
  confidence: z.number(),
  reasons: z.string()
});

export type AIQualificationData = z.infer<typeof AIQualificationSchema>;
