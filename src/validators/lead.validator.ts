import { LeadStatus } from "@prisma/client";
import { z } from "zod";

/**
 * --------------------------------------------------
 * Webhook Ingestion Schema
 * --------------------------------------------------
 */
export const leadIngestionSchema = z.object({
  source: z.string().min(1, "Source is required"),
  organizationId: z.string().min(1, "Organization ID is required"),
  idempotencyKey: z.string().min(1, "Idempotency key is required"),
  payload: z.object({
    name: z.string().min(1, "Name is required"),
    email: z.string().email("Invalid email").optional().nullable(),
    phone: z.string().optional().nullable(),
    company: z.string().optional().nullable(),
  }).passthrough(),
});

/**
 * --------------------------------------------------
 * Create Lead
 * --------------------------------------------------
 */
export const createLeadSchema = z.object({
  name: z
    .string({ required_error: "Lead name is required." })
    .trim()
    .min(1, "Lead name is required."),

  phone: z
    .string()
    .trim()
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),

  email: z
    .string()
    .trim()
    .email("Invalid email address.")
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),

  website: z
    .string()
    .trim()
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),

  address: z
    .string()
    .trim()
    .optional()
    .nullable()
    .or(z.literal("").transform(() => null)),

  customFields: z.record(z.any()).optional().nullable(),

  company: z
    .string()
    .trim()
    .optional()
    .nullable(),

  industry: z.string().trim().optional().nullable(),
  companySize: z.string().trim().optional().nullable(),
  jobTitle: z.string().trim().optional().nullable(),

  city: z
    .string()
    .trim()
    .optional()
    .nullable(),

  state: z
    .string()
    .trim()
    .optional()
    .nullable(),

  country: z
    .string()
    .trim()
    .optional()
    .nullable(),

  language: z
    .string()
    .trim()
    .optional()
    .nullable(),

  pinCode: z
    .string()
    .trim()
    .optional()
    .nullable(),

  territory: z
    .string()
    .trim()
    .optional()
    .nullable(),

  product: z
    .string()
    .trim()
    .optional()
    .nullable(),

  budget: z
    .coerce
    .number()
    .nonnegative()
    .optional()
    .nullable(),

  source: z
    .string()
    .trim()
    .optional()
    .nullable(),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  assignedToId: z
    .string()
    .trim()
    .optional()
    .nullable(),

  externalId: z
    .string()
    .trim()
    .optional()
    .nullable(),

  tags: z
    .array(
      z.string().trim().min(1)
    )
    .default([]),

  note: z
    .string()
    .trim()
    .optional()
    .nullable(),

  notes: z
    .string()
    .trim()
    .optional()
    .nullable(),
});

/**
 * --------------------------------------------------
 * List Leads
 * --------------------------------------------------
 */
export const listLeadSchema = z.object({
  cursor: z.string().optional(),

  // Page-based pagination support (used by the frontend Leads list).
  // Optional so existing cursor-based callers are unaffected.
  page: z.coerce
    .number()
    .int()
    .positive()
    .optional(),

  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  city: z.string().trim().optional(),

  source: z.string().trim().optional(),

  assignedToId: z.string().trim().optional(),

  q: z.string().trim().optional(),

  tags: z.string().trim().optional(),

  createdFrom: z.string().optional(),

  createdTo: z.string().optional(),
});

/**
 * --------------------------------------------------
 * Update Lead
 * --------------------------------------------------
 */
export const updateLeadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .optional(),

  phone: z
    .string()
    .trim()
    .optional()
    .nullable(),

  email: z
    .string()
    .trim()
    .email("Invalid email address.")
    .optional()
    .nullable(),

  company: z
    .string()
    .trim()
    .optional()
    .nullable(),

  industry: z.string().trim().optional().nullable(),
  companySize: z.string().trim().optional().nullable(),
  jobTitle: z.string().trim().optional().nullable(),

  city: z
    .string()
    .trim()
    .optional()
    .nullable(),

  state: z
    .string()
    .trim()
    .optional()
    .nullable(),
  country: z
    .string()
    .trim()
    .optional()
    .nullable(),

  language: z
    .string()
    .trim()
    .optional()
    .nullable(),

  pinCode: z
    .string()
    .trim()
    .optional()
    .nullable(),

  territory: z
    .string()
    .trim()
    .optional()
    .nullable(),

  product: z
    .string()
    .trim()
    .optional()
    .nullable(),

  budget: z
    .coerce
    .number()
    .nonnegative()
    .optional()
    .nullable(),

  source: z
    .string()
    .trim()
    .optional()
    .nullable(),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  assignedToId: z
    .string()
    .trim()
    .optional()
    .nullable(),

  tags: z
    .array(
      z.string().trim().min(1)
    )
    .optional(),
});

/**
 * --------------------------------------------------
 * Assign Lead
 * --------------------------------------------------
 */
export const assignLeadSchema = z.object({
  assignedToId: z
    .string()
    .trim()
    .min(1),
});

/**
 * --------------------------------------------------
 * Lead Note
 * --------------------------------------------------
 */
export const leadNoteSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1),
});

export const getLeadScoreSchema = z.object({
  leadId: z
    .string()
    .trim()
    .min(1),
});

export const updateLeadScoreConfigSchema = z.object({
  sourceWeights: z
    .record(z.string(), z.coerce.number().int().min(0))
    .optional(),

  statusWeights: z
    .record(z.string(), z.coerce.number().int())
    .optional(),

  emailWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  callWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  meetingWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  assignedWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  newLeadWeight: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  agingPenaltyPerDay: z.coerce
    .number()
    .int()
    .min(0)
    .optional(),

  icpCriteria: z.object({
    industry: z.object({ weight: z.coerce.number().nonnegative().optional(), values: z.array(z.string().trim().min(1)).optional() }).optional(),
    size: z.object({ weight: z.coerce.number().nonnegative().optional(), values: z.array(z.string().trim().min(1)).optional() }).optional(),
    location: z.object({ weight: z.coerce.number().nonnegative().optional(), values: z.array(z.string().trim().min(1)).optional() }).optional(),
    title: z.object({ weight: z.coerce.number().nonnegative().optional(), values: z.array(z.string().trim().min(1)).optional() }).optional(),
    budget: z.object({ weight: z.coerce.number().nonnegative().optional(), min: z.coerce.number().nonnegative().optional(), max: z.coerce.number().nonnegative().optional() }).optional(),
  }).optional(),
  engagementWeights: z.record(z.string(), z.coerce.number().nonnegative()).optional(),
  cadenceLambdas: z.record(z.string(), z.coerce.number().nonnegative()).optional(),
  cadenceThresholds: z.record(z.string(), z.coerce.number().positive()).optional(),
  riskRules: z.object({
    inactivityWeight: z.coerce.number().nonnegative().max(100).optional(),
    negativeSentimentWeight: z.coerce.number().nonnegative().max(100).optional(),
    missedFollowUpWeight: z.coerce.number().nonnegative().max(100).optional(),
  }).optional(),
  priorityThresholds: z.record(
    z.string().trim().min(1).max(64),
    z.coerce.number().min(0).max(100)
  ).refine((thresholds) => Object.keys(thresholds).length > 0, {
    message: "At least one priority tier threshold is required.",
  }).optional(),
  aiConfidenceThreshold: z.coerce.number().min(0).max(1).optional(),

  dimensions: z.array(z.object({
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(128),
    description: z.string().trim().max(500).optional(),
    weight: z.coerce.number().positive().optional(),
  })).superRefine((dimensions, context) => {
    const keys = new Set<string>();
    dimensions.forEach((dimension, index) => {
      if (keys.has(dimension.key)) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: [index, "key"], message: "Dimension keys must be unique." });
      }
      keys.add(dimension.key);
    });
  }).optional(),
});

export const deleteLeadSchema = z.object({
  leadId: z
    .string()
    .trim()
    .min(1),
});

export const searchLeadSchema = z.object({
  q: z
    .string()
    .trim()
    .optional(),

  cursor: z
    .string()
    .trim()
    .optional(),

  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20),

  sortBy: z
    .enum([
      "createdAt",
      "updatedAt",
      "name",
      "company",
      "city",
      "status",
      "source",
    ])
    .default("createdAt"),

  sortOrder: z
    .enum(["asc", "desc"])
    .default("desc"),
});

export const advancedFilterSchema = z.object({
  cursor: z
    .string()
    .trim()
    .optional(),

  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(100)
    .default(20),

  status: z
    .nativeEnum(LeadStatus)
    .optional(),

  source: z
    .string()
    .trim()
    .optional(),

  city: z
    .string()
    .trim()
    .optional(),

  company: z
    .string()
    .trim()
    .optional(),

  email: z
    .string()
    .trim()
    .optional(),

  phone: z
    .string()
    .trim()
    .optional(),

  assignedToId: z
    .string()
    .trim()
    .optional(),

  tags: z
    .string()
    .trim()
    .optional(),

  createdFrom: z
    .string()
    .optional(),

  createdTo: z
    .string()
    .optional(),

  updatedFrom: z
    .string()
    .optional(),

  updatedTo: z
    .string()
    .optional(),

  sortBy: z
    .enum([
      "createdAt",
      "updatedAt",
      "name",
      "company",
      "city",
      "status",
      "source",
    ])
    .default("createdAt"),

  sortOrder: z
    .enum(["asc", "desc"])
    .default("desc"),
});

export const saveLeadViewSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1),

  filterJson: z.record(z.any()),

  isShared: z
    .boolean()
    .optional()
    .default(false),
});

export const updateLeadViewSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .optional(),

  filterJson: z
    .record(z.any())
    .optional(),

  isShared: z
    .boolean()
    .optional(),
});

export const deleteLeadViewSchema = z.object({
  viewId: z
    .string()
    .trim()
    .min(1),
});

export const listSavedViewsSchema = z.object({
  isShared: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

export const bulkAssignLeadSchema = z.object({
  ids: z
    .array(
      z.string()
        .trim()
        .min(1)
    )
    .min(1)
    .max(500),

  assignedToId: z
    .string()
    .trim()
    .min(1),
});

export const bulkAssignByRuleLeadSchema = z.object({
  ids: z
    .array(
      z.string()
        .trim()
        .min(1)
    )
    .min(1)
    .max(500),
});

export const bulkUpdateLeadSchema = z.object({
  ids: z
    .array(
      z.string()
        .trim()
        .min(1)
    )
    .min(1)
    .max(500),

  data: updateLeadSchema
    .partial()
    .refine(
      (data) => Object.keys(data).length > 0,
      {
        message: "At least one field is required.",
      }
    ),
});

export const bulkDeleteLeadSchema = z.object({
  ids: z
    .array(
      z.string()
        .trim()
        .min(1)
    )
    .min(1)
    .max(500),
});

export const getLeadShareSchema = z.object({
  leadId: z
    .string()
    .trim()
    .min(1),
});

export const exportLeadSharePdfSchema = z.object({
  leadId: z
    .string()
    .trim()
    .min(1),
});

/**
 * --------------------------------------------------
 * Exported Types
 * --------------------------------------------------
 */
export type GetLeadShareInput =
  z.infer<typeof getLeadShareSchema>;

export type ExportLeadSharePdfInput =
  z.infer<typeof exportLeadSharePdfSchema>;
  
export type BulkAssignLeadInput =
  z.infer<typeof bulkAssignLeadSchema>;

export type BulkAssignByRuleLeadInput =
  z.infer<typeof bulkAssignByRuleLeadSchema>;

export type BulkUpdateLeadInput =
  z.infer<typeof bulkUpdateLeadSchema>;

export type BulkDeleteLeadInput =
  z.infer<typeof bulkDeleteLeadSchema>;

export type SearchLeadInput =
  z.infer<typeof searchLeadSchema>;

export type AdvancedFilterInput =
  z.infer<typeof advancedFilterSchema>;

export type SaveLeadViewInput =
  z.infer<typeof saveLeadViewSchema>;

export type UpdateLeadViewInput =
  z.infer<typeof updateLeadViewSchema>;

export type DeleteLeadViewInput =
  z.infer<typeof deleteLeadViewSchema>;

export type ListSavedViewsInput =
  z.infer<typeof listSavedViewsSchema>;

export type DeleteLeadInput =
  z.infer<typeof deleteLeadSchema>;

export type GetLeadScoreInput =
  z.infer<typeof getLeadScoreSchema>;

export type UpdateLeadScoreConfigInput =
  z.infer<typeof updateLeadScoreConfigSchema>;

export type CreateLeadInput =
  z.infer<typeof createLeadSchema>;

export type ListLeadInput =
  z.infer<typeof listLeadSchema>;

export type UpdateLeadInput =
  z.infer<typeof updateLeadSchema>;

export type AssignLeadInput =
  z.infer<typeof assignLeadSchema>;

export type LeadNoteInput =
  z.infer<typeof leadNoteSchema>;

export const leadLifecycleTransitionSchema = z.object({
  toStatus: z.nativeEnum(LeadStatus, {
    errorMap: () => ({ message: "Invalid lead status." }),
  }),
  reason: z.string().trim().max(1000).optional(),
});

export const nurtureStartSchema = z.object({
  reason: z.string().trim().min(1, "Reason is required to start nurture.").max(1000),
  automationTemplateId: z.string().trim().optional(),
});

export type LeadLifecycleTransitionInput = z.infer<typeof leadLifecycleTransitionSchema>;
export type NurtureStartInput = z.infer<typeof nurtureStartSchema>;

/**
 * --------------------------------------------------
 * Buying Intent Signals & Identity Resolution
 * --------------------------------------------------
 */
export const buyingIntentSignalSchema = z.object({
  sourceText: z.string().min(1),
  sourceType: z.enum(["WEBSITE", "EMAIL_OPEN", "PRODUCT_CLICK", "OTHER"]).default("OTHER"),
  score: z.number().min(0).max(100),
});

export const anonymousSessionLinkSchema = z.object({
  sessionId: z.string().min(1),
  leadId: z.string().min(1),
  consentGranted: z.boolean().refine(val => val === true, {
    message: "Consent must be explicitly granted for identity resolution.",
  }),
});

/**
 * --------------------------------------------------
 * SLA & Feedback Loop
 * --------------------------------------------------
 */
export const slaConfigurationSchema = z.object({
  maxResponseTimeMinutes: z.number().int().min(1),
  escalationRule: z.string().min(1),
  escalateToId: z.string().min(1).optional(),
});

export const leadOutcomeFeedbackSchema = z.object({
  outcome: z.enum(["WON", "LOST", "DEAD"]),
  reason: z.string().optional(),
  feedbackScore: z.number().min(0).max(100).optional(),
});
