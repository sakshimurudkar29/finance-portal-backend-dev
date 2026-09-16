import { z } from "zod";
import { LEAD_ENRICHMENT_SUPPORTED_FIELDS } from "../services/lead/enrichment/leadEnrichment.interface";

export const leadEnrichmentRequestSchema = z.object({
  provider: z.string().trim().optional(),
  force: z.boolean().optional().default(false),
  fields: z.array(z.string()).optional(),
});

export const leadQualifyRequestSchema = z.object({
  forceRecalculate: z.boolean().optional().default(false),
  cadence: z.string().trim().optional(),
});

export const leadQualificationOverrideSchema = z.object({
  status: z.enum(["QUALIFIED", "UNQUALIFIED", "REVIEW_NEEDED"]),
  reason: z.string().trim().min(3, "Reason must be at least 3 characters.").max(500),
});

export const leadEnrichmentOverrideSchema = z.object({
  fieldName: z.enum(LEAD_ENRICHMENT_SUPPORTED_FIELDS),
  fieldValue: z.string().trim().min(1, "Field value cannot be empty.").max(255),
});

export type LeadEnrichmentRequestInput = z.infer<typeof leadEnrichmentRequestSchema>;
export type LeadQualifyRequestInput = z.infer<typeof leadQualifyRequestSchema>;
export type LeadQualificationOverrideInput = z.infer<typeof leadQualificationOverrideSchema>;
export type LeadEnrichmentOverrideInput = z.infer<typeof leadEnrichmentOverrideSchema>;
