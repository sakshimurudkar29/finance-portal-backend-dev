import { z } from "zod";

export const outreachChannelSchema = z.enum(["EMAIL", "WHATSAPP", "CALL_SCRIPT", "LINKEDIN"]);
export const outreachToneSchema = z.enum(["PROFESSIONAL", "CASUAL", "PERSUASIVE", "URGENT"]);
export const outreachDraftStatusSchema = z.enum(["DRAFT", "APPROVED", "SENT", "DISCARDED"]);

export const groundingCitationSchema = z.object({
  source: z.enum(["CRM", "ACTIVITY", "MEETING_BRIEF", "KNOWLEDGE", "TEMPLATE"]),
  entityType: z.string(),
  entityId: z.string().optional(),
  field: z.string(),
  value: z.string(),
  fact: z.string(),
});

export const generateOutreachSchema = z.object({
  targetEntityType: z.enum(["CUSTOMER", "DEAL", "CONTACT", "LEAD"]),
  targetEntityId: z.string().min(1, "targetEntityId is required"),
  channel: outreachChannelSchema,
  tone: outreachToneSchema.optional().default("PROFESSIONAL"),
  objective: z.string().optional(),
  templateId: z.string().optional(),
  customPromptInstructions: z.string().optional(),
});

export const updateDraftStatusSchema = z.object({
  status: outreachDraftStatusSchema,
});

export const generatedOutreachOutputSchema = z.object({
  subject: z.string().optional(),
  body: z.string().min(1, "Outreach body must not be empty"),
  tone: outreachToneSchema.optional(),
  callToAction: z.string().optional(),
  groundingCitations: z.array(groundingCitationSchema),
});

export const outreachDraftFilterSchema = z.object({
  targetEntityType: z.string().optional(),
  targetEntityId: z.string().optional(),
  channel: outreachChannelSchema.optional(),
  status: outreachDraftStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});
