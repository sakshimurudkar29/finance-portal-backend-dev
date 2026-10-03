import { z } from "zod";

export const meetingPrepRequestSchema = z.object({
  meetingId: z.string().optional(),
  dealId: z.string().optional(),
  customerId: z.string().optional(),
  contactId: z.string().optional(),
  leadId: z.string().optional(),
  meetingTitle: z.string().optional(),
  scheduledStartTime: z.union([z.string(), z.date()]).optional(),
  attendeeEmails: z.array(z.string()).optional(),
});

export const transcriptProcessRequestSchema = z.object({
  transcript: z.string().min(10, "Transcript must be at least 10 characters long"),
  meetingId: z.string().optional(),
  activityId: z.string().optional(),
  dealId: z.string().optional(),
  customerId: z.string().optional(),
  contactId: z.string().optional(),
});

export const structuredActionItemSchema = z.object({
  task: z.string().min(1),
  assignee: z.string().nullable().optional(),
  dueDate: z.string().nullable().optional(),
  evidence: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.85),
});

export const structuredCommitmentSchema = z.object({
  description: z.string().min(1),
  owner: z.string().nullable().optional(),
  status: z.string().default("PENDING"),
  evidence: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.85),
});

export const structuredObjectionSchema = z.object({
  objection: z.string().min(1),
  objectionType: z.string().default("GENERAL"),
  response: z.string().nullable().optional(),
  resolved: z.boolean().default(false),
  evidence: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.85),
});

export const structuredRequirementSchema = z.object({
  requirement: z.string().min(1),
  status: z.enum(["MENTIONED", "CONFIRMED", "BLOCKER"]).default("MENTIONED"),
  evidence: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).default(0.85),
});

export const structuredRiskSchema = z.object({
  type: z.string().default("GENERAL"),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  description: z.string(),
  evidence: z.string().optional(),
});

export const structuredParticipantSchema = z.object({
  name: z.string(),
  role: z.string().optional(),
  sentiment: z.enum(["POSITIVE", "NEUTRAL", "NEGATIVE", "UNKNOWN"]).optional().default("NEUTRAL"),
});

export const structuredMeetingIntelligenceOutputSchema = z.object({
  summary: z.string(),
  actionItems: z.array(structuredActionItemSchema).default([]),
  commitments: z.array(structuredCommitmentSchema).default([]),
  objections: z.array(structuredObjectionSchema).default([]),
  requirements: z.array(structuredRequirementSchema).default([]),
  importantTopics: z.array(z.string()).default([]),
  risks: z.array(structuredRiskSchema).default([]),
  participants: z.array(structuredParticipantSchema).default([]),
});
