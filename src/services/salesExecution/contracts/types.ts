import { z } from "zod";
import {
  ActivityEventStatus,
  MeetingIntelligenceStatus,
  SequenceStatus,
  SequenceStepType,
  SequenceEnrollmentStatus,
  SequenceExecutionStatus,
  PlaybookRecommendationStatus,
  QuoteStatus,
  ESignEnvelopeStatus,
  OpportunityType,
  DealStage,
} from "@prisma/client";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Activity Contracts & Schemas
// ─────────────────────────────────────────────────────────────────────────────

export const NormalizedActivityTypeSchema = z.enum([
  "EMAIL_SENT",
  "EMAIL_OPENED",
  "EMAIL_CLICKED",
  "EMAIL_REPLIED",
  "CALL_SCHEDULED",
  "CALL_COMPLETED",
  "MEETING_SCHEDULED",
  "MEETING_COMPLETED",
  "NOTE_ADDED",
  "TASK_COMPLETED",
  "SEQUENCE_ENROLLED",
  "SEQUENCE_STEP_EXECUTED",
  "QUOTE_CREATED",
  "QUOTE_VIEWED",
  "QUOTE_SIGNED",
  "OPT_OUT",
  "CONVERSION",
]);

export type NormalizedActivityType = z.infer<typeof NormalizedActivityTypeSchema>;

export const ActivityIngestPayloadSchema = z.object({
  idempotencyKey: z.string().min(1).describe("Unique client-generated idempotency key"),
  eventType: NormalizedActivityTypeSchema,
  entityType: z.enum(["DEAL", "CONTACT", "LEAD", "CLIENT"]),
  entityId: z.string().min(1),
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  leadId: z.string().optional(),
  actorId: z.string().optional(),
  actorType: z.string().optional().default("USER"),
  payload: z.record(z.any()).default({}),
  timestamp: z.string().datetime().optional(),
});

export type ActivityIngestPayload = z.input<typeof ActivityIngestPayloadSchema>;

export interface ActivityProcessingResultDto {
  id: string;
  organizationId: string;
  idempotencyKey: string;
  eventType: string;
  entityType: string;
  entityId: string;
  status: ActivityEventStatus;
  processedAt: Date | null;
  timelineEventId?: string;
  isDuplicate: boolean;
  error?: string | null;
}

export const ActivityTimelineFilterSchema = z.object({
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  leadId: z.string().optional(),
  eventType: z.string().optional(),
  limit: z.coerce.number().min(1).max(100).default(20),
  cursor: z.string().optional(),
});

export type ActivityTimelineFilterDto = z.infer<typeof ActivityTimelineFilterSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// 2. AI Meeting Intelligence Contracts & Schemas
// ─────────────────────────────────────────────────────────────────────────────

export const MeetingPrepRequestSchema = z.object({
  includeSignals: z.boolean().optional().default(true),
  customInstructions: z.string().optional(),
});

export type MeetingPrepRequest = z.infer<typeof MeetingPrepRequestSchema>;

export const MeetingPrepOutputSchema = z.object({
  executiveBrief: z.string(),
  talkingPoints: z.array(z.string()),
  expectedObjections: z.array(
    z.object({
      objection: z.string(),
      recommendedResponse: z.string(),
    })
  ),
  recentSignals: z.array(z.string()),
  riskSummary: z.string().optional(),
});

export type MeetingPrepOutput = z.infer<typeof MeetingPrepOutputSchema>;

export const MeetingExtractionRequestSchema = z.object({
  transcript: z.string().min(10, "Transcript must be at least 10 characters"),
  notes: z.string().optional(),
});

export type MeetingExtractionRequest = z.infer<typeof MeetingExtractionRequestSchema>;

export const MeetingExtractionOutputSchema = z.object({
  summary: z.string(),
  keyPoints: z.array(
    z.object({
      point: z.string(),
      evidence: z.string(),
      confidence: z.number().min(0).max(1),
    })
  ),
  actionItems: z.array(
    z.object({
      task: z.string(),
      assignee: z.string().optional(),
      dueDate: z.string().optional(),
      evidence: z.string(),
      confidence: z.number().min(0).max(1),
    })
  ),
  decisions: z.array(
    z.object({
      decision: z.string(),
      evidence: z.string(),
      confidence: z.number().min(0).max(1),
    })
  ),
  suggestedActions: z.array(
    z.object({
      action: z.string(),
      priority: z.enum(["LOW", "MEDIUM", "HIGH"]),
      reason: z.string(),
    })
  ),
});

export type MeetingExtractionOutput = z.infer<typeof MeetingExtractionOutputSchema>;

export interface MeetingIntelligenceDto {
  id: string;
  meetingId: string;
  organizationId: string;
  status: MeetingIntelligenceStatus;
  prepBrief?: MeetingPrepOutput | null;
  summary?: string | null;
  keyPoints?: any[];
  actionItems?: any[];
  decisions?: any[];
  suggestedActions?: any[];
  tokensUsed?: number | null;
  modelName?: string | null;
  lastError?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Sequence & Worker Contracts
// ─────────────────────────────────────────────────────────────────────────────

export const CreateSequenceSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  steps: z
    .array(
      z.object({
        stepOrder: z.number().int().min(1),
        stepType: z.enum([
          "EMAIL",
          "SEND_EMAIL",
          "TASK",
          "CALL",
          "CALL_TASK",
          "WAIT",
          "WAIT_DELAY",
          "LINKEDIN",
          "WHATSAPP",
          "SEND_WHATSAPP",
          "WAIT_CONDITION",
          "BRANCH_CONDITION",
          "CUSTOM_ACTION",
        ]),
        delayDays: z.number().int().min(0).default(0),
        delayHours: z.number().int().min(0).default(0),
        templateId: z.string().optional(),
        subject: z.string().optional(),
        content: z.string().optional(),
        config: z.record(z.any()).optional(),
      })
    )
    .min(1, "A sequence must contain at least one step"),
});

export type CreateSequenceDto = z.infer<typeof CreateSequenceSchema>;

export const EnrollSequenceSchema = z.object({
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  leadId: z.string().optional(),
  metadata: z.record(z.any()).optional(),
});

export type EnrollSequenceDto = z.infer<typeof EnrollSequenceSchema>;

export interface SequenceEnrollmentDto {
  id: string;
  organizationId: string;
  sequenceId: string;
  dealId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  currentStepIndex: number;
  status: SequenceEnrollmentStatus;
  lastExecutedAt?: Date | null;
  nextRunAt?: Date | null;
  failureReason?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. Playbook & Recommendation Contracts
// ─────────────────────────────────────────────────────────────────────────────

export const CreatePlaybookSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  dealType: z.enum(["NEW_BUSINESS", "RENEWAL", "EXPANSION", "CROSS_SELL", "UPSELL"]).optional(),
  dealStage: z.enum(["NEW", "WARM", "HOT", "DEAD", "WON", "LOST"]).optional(),
  targetAudience: z.string().optional(),
  rules: z.record(z.any()).optional(),
  steps: z.array(
    z.object({
      order: z.number().int().min(1),
      title: z.string(),
      description: z.string(),
      actionType: z.string(),
      mandatory: z.boolean().default(false),
    })
  ),
});

export type CreatePlaybookDto = z.infer<typeof CreatePlaybookSchema>;

export interface PlaybookRecommendationDto {
  id: string;
  organizationId: string;
  playbookId: string;
  dealId: string;
  playbookName: string;
  status: PlaybookRecommendationStatus;
  contextMatchScore: number;
  recommendedSteps: any[];
  createdAt: Date;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Quote & E-Sign Contracts
// ─────────────────────────────────────────────────────────────────────────────

export const QuoteItemInputSchema = z.object({
  productId: z.string().optional(),
  name: z.string().min(1),
  description: z.string().optional(),
  quantity: z.number().positive().default(1),
  unitPrice: z.number().nonnegative(),
});

export const CreateQuoteSchema = z.object({
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  currency: z.string().default("USD"),
  discountPercentage: z.number().min(0).max(100).default(0),
  taxAmount: z.number().min(0).default(0),
  termsAndConditions: z.string().optional(),
  validUntil: z.string().datetime().optional(),
  templateId: z.string().optional(),
  items: z.array(QuoteItemInputSchema).min(1, "At least one item required"),
});

export type CreateQuoteDto = z.infer<typeof CreateQuoteSchema>;

export const ESignWebhookPayloadSchema = z.object({
  eventId: z.string().min(1),
  envelopeId: z.string().min(1),
  eventType: z.enum([
    "ENVELOPE_SENT",
    "ENVELOPE_DELIVERED",
    "ENVELOPE_SIGNED",
    "ENVELOPE_DECLINED",
    "ENVELOPE_EXPIRED",
  ]),
  signerEmail: z.string().email().optional(),
  signerName: z.string().optional(),
  signedDocumentUrl: z.string().url().optional(),
  signatureIp: z.string().optional(),
  timestamp: z.string().datetime().optional(),
  metadata: z.record(z.any()).optional(),
});

export type ESignWebhookPayload = z.infer<typeof ESignWebhookPayloadSchema>;

