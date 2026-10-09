import { z } from "zod";

export const proposalRiskLevelSchema = z.enum(["LOW", "MEDIUM", "HIGH"]);
export const proposalApprovalRequirementSchema = z.enum(["AUTO_APPLY", "REQUIRES_APPROVAL", "BLOCKED"]);
export const proposalStatusSchema = z.enum(["PENDING", "APPROVED", "REJECTED", "APPLIED", "CANCELLED"]);
export const proposalRiskCategorySchema = z.enum([
  "FINANCIAL",
  "STAGE_CHANGE",
  "OWNERSHIP",
  "LIFECYCLE",
  "SENSITIVE_DATA",
  "METADATA",
]);

export const createProposalSchema = z.object({
  targetEntityType: z.string().min(1, "targetEntityType is required"),
  targetEntityId: z.string().min(1, "targetEntityId is required"),
  field: z.string().min(1, "field is required"),
  currentValue: z.any().optional(),
  proposedValue: z.any(),
  fieldChanges: z.record(z.object({
    oldValue: z.any().optional(),
    newValue: z.any(),
  })).optional(),
  confidence: z.number().min(0).max(1).optional(),
  rationale: z.string().min(1, "rationale is required"),
  evidenceIds: z.array(z.string()).optional().default([]),
  triggeringSignal: z.string().optional(),
  source: z.string().optional(),
  riskCategory: proposalRiskCategorySchema.optional(),
});

export const approveProposalSchema = z.object({
  notes: z.string().optional(),
});

export const rejectProposalSchema = z.object({
  reason: z.string().min(1, "Rejection reason is required"),
});

export const applyProposalSchema = z.object({
  force: z.boolean().optional().default(false),
});

export const proposalFilterSchema = z.object({
  targetEntityType: z.string().optional(),
  targetEntityId: z.string().optional(),
  status: proposalStatusSchema.optional(),
  riskLevel: proposalRiskLevelSchema.optional(),
  riskCategory: z.string().optional(),
  approvalRequirement: proposalApprovalRequirementSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export const crmApprovalRuleSchema = z.object({
  targetEntityType: z.string().min(1, "targetEntityType is required"),
  fieldName: z.string().min(1, "fieldName is required"),
  riskLevel: proposalRiskLevelSchema.default("LOW"),
  approvalRequirement: proposalApprovalRequirementSchema.default("REQUIRES_APPROVAL"),
  minConfidenceAutoApply: z.number().min(0).max(1).nullable().optional(),
  isActive: z.boolean().default(true),
  description: z.string().optional(),
});
