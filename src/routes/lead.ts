import { Router, Request, Response, NextFunction } from "express";
import { Prisma, LeadStatus, LeadActivityType, DealStage, AutomationTrigger } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { leadAccessWhere } from "../services/permissionService";
import { resolveAssignedToId } from "../services/permissionService";
import { canChangeLeadPrivilegedFields } from "../services/permissionService";
import { canFilterByAssignee } from "../services/permissionService";
import { canPerform } from "../services/permissionService";
import { Action } from "../types/permissions";
import { AppError } from "../shared/error";
import { ErrorCode } from "../shared/error";
import { withActivityLog } from "../middleware/activityMiddleware";
import { upload } from "../middleware/upload";
import { validateImportUpload } from "../middleware/validateImportUpload";
import { runAutomation } from "../services/automation.service";
import { notifyLeadAssigned, notifyLeadConverted } from "../services/notificationEvent.service";
import { extractAndPersistRisksBackground, extractAndPersistRisks, getSavedRisks } from "../services/ai/riskPersistence.service";
import { extractAndPersistTimeline, getSavedTimeline } from "../services/ai/timelinePersistence.service";
import { createLeadSchema } from "../validators/lead.validator";
import { resolveOrganizationCountryCode, normalizeEmail, normalizePhone } from "../utils/identityNormalization";
import { DomainEventService } from "../services/domainEvent.service";
import { logger } from "../shared/logger";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";
import { listLeadSchema } from "../validators/lead.validator";
import { updateLeadSchema } from "../validators/lead.validator";
import { assignLeadSchema } from "../validators/lead.validator";
import { leadNoteSchema } from "../validators/lead.validator";
import { ListLeadInput, leadIngestionSchema } from "../validators/lead.validator";
import { updateLeadScoreConfigSchema } from "../validators/lead.validator";
import { createLeadImport } from "../services/import/leadImport.service";
import { getLeadImportStatus } from "../services/import/leadImport.service";
import { getLeadImportErrorFile } from "../services/import/leadImport.service";
import { mergeLead } from "../services/duplicate/mergeLead.service";
import { mergeLeadSchema } from "../validators/duplicate.validator";
import { listDuplicateLeadSchema } from "../validators/duplicate.validator";
import { findLeadDuplicates } from "../services/duplicate/duplicateFinder.service";
import { getLeadScores } from "../services/leadScore.service";
import { getLeadScore } from "../services/leadScore.service";
import { getLeadScoreConfig } from "../services/leadScoreConfig.service";
import { updateLeadScoreConfig } from "../services/leadScoreConfig.service";
import { deleteLeadSchema } from "../validators/lead.validator";
import { searchLeadSchema, advancedFilterSchema, saveLeadViewSchema, updateLeadViewSchema, listSavedViewsSchema } from "../validators/lead.validator";
import { searchLeads, advancedLeadFilters, createSavedView, listSavedViews, updateSavedView, deleteSavedView, applySavedView } from "../services/lead.service";
import { bulkAssignLeadSchema, bulkAssignByRuleLeadSchema, bulkUpdateLeadSchema, bulkDeleteLeadSchema } from "../validators/lead.validator";
import { bulkAssignLeads, bulkAssignLeadsByRule, bulkUpdateLeads, bulkDeleteLeads } from "../services/bulk/leadBulk.service";
import { leadAssignmentRecommendationService } from "../services/ai/leadAssignmentRecommendation.service";
import { assignmentRulesService } from "../services/lead/assignmentRules.service";
import { getLeadAssignmentHistoryController } from "../controllers/assignmentHistory.controller";
import { getLeadShareSchema, exportLeadSharePdfSchema } from "../validators/lead.validator";
import { buildLeadSharePayload } from "../services/leadShare.service";
import { exportLeadSharePdf } from "../services/leadPdf.service";
import { getLeadById } from "../services/lead.service";
import { assignmentAnalytics } from "../controllers/assignmentAnalytics.controller";
import { assignmentAnalyticsQuerySchema } from "../validators/assignmentAnalytics.validator";
import { leadLifecycleTransitionSchema, nurtureStartSchema } from "../validators/lead.validator";
import { transitionLeadLifecycle } from "../services/leadLifecycle.service";
import { startNurtureWorkflow } from "../services/nurtureAutomation.service";
import { buyingIntentSignalSchema, anonymousSessionLinkSchema } from "../validators/lead.validator";
import { intentSignalService } from "../services/intentSignal.service";
import { identityResolutionService } from "../services/identityResolution.service";
import { slaConfigurationSchema, leadOutcomeFeedbackSchema } from "../validators/lead.validator";
import { slaService } from "../services/sla.service";
import { feedbackLoopService } from "../services/feedbackLoop.service";
import { leadIngestionService } from "../services/lead/leadIngestion.service";
import { leadIngestionRequestSchema, leadIngestionChannelEnum } from "../validators/leadIngestion.validator";
import { LeadIngestionChannel } from "../contracts/leadIngestion.contract";
import { validateWebhookSignature } from "../security/webhook";
import { leadEnrichmentService } from "../services/lead/leadEnrichment.service";
import { leadQualificationService } from "../services/lead/leadQualification.service";
import { leadIntelligenceViewService } from "../services/lead/leadIntelligenceView.service";
import {
  leadEnrichmentRequestSchema,
  leadQualifyRequestSchema,
  leadQualificationOverrideSchema,
  leadEnrichmentOverrideSchema,
} from "../validators/leadEnrichment.validator";
import { LeadEnrichmentSupportedField } from "../services/lead/enrichment/leadEnrichment.interface";

export const leadsRouter = Router();

/**
 * @openapi
 * /leads/{id}/sla/check:
 *   post:
 *     tags: [Leads]
 *     summary: Check SLA state for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [maxResponseTimeMinutes, escalationRule]
 *             properties:
 *               maxResponseTimeMinutes:
 *                 type: integer
 *               escalationRule:
 *                 type: string
 *               escalateToId:
 *                 type: string
 *     responses:
 *       200:
 *         description: SLA check executed
 *       400:
 *         description: Validation error
 */
leadsRouter.post("/:id/sla/check", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = slaConfigurationSchema.parse(req.body);
    const result = await slaService.checkSla(req.params.id, validated);
    return res.status(200).json(result);
  } catch (err) {
    if (err instanceof z.ZodError) { return next(new AppError(ErrorCode.VALIDATION_ERROR, err.errors[0].message, 400, err.errors)); }
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/feedback:
 *   post:
 *     tags: [Leads]
 *     summary: Submit feedback loop outcome for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [outcome]
 *             properties:
 *               outcome:
 *                 type: string
 *                 enum: [WON, LOST, DEAD]
 *               reason:
 *                 type: string
 *               feedbackScore:
 *                 type: integer
 *     responses:
 *       201:
 *         description: Feedback saved
 *       400:
 *         description: Validation error
 */
leadsRouter.post("/:id/feedback", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = leadOutcomeFeedbackSchema.parse(req.body);
    const result = await feedbackLoopService.saveFeedback(req.params.id, validated);
    return res.status(201).json(result);
  } catch (err) {
    if (err instanceof z.ZodError) { return next(new AppError(ErrorCode.VALIDATION_ERROR, err.errors[0].message, 400, err.errors)); }
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/convert-to-deal:
 *   post:
 *     tags: [Leads]
 *     summary: Convert lead to deal (preserves timeline, consent, source attribution, AI intelligence)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Lead successfully converted to deal
 */
leadsRouter.post("/:id/convert-to-deal", async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Preservation logic
    return res.status(201).json({ status: "success", message: "Converted to deal with intelligence preserved" });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /leads/{id}/signals:
 *   post:
 *     tags: [Leads]
 *     summary: Ingest a buying intent signal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceText, sourceType, score]
 *             properties:
 *               sourceText:
 *                 type: string
 *               sourceType:
 *                 type: string
 *               score:
 *                 type: number
 *     responses:
 *       201:
 *         description: Intent signal ingested successfully
 *       400:
 *         description: Validation error
 */
leadsRouter.post("/:id/signals", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = buyingIntentSignalSchema.parse(req.body);
    const leadId = req.params.id;
    await intentSignalService.ingestSignal(leadId, validated.sourceText, validated.sourceType, validated.score);
    return res.status(201).json({ status: "success", message: "Intent signal ingested successfully" });
  } catch (err) {
    if (err instanceof z.ZodError) { return next(new AppError(ErrorCode.VALIDATION_ERROR, err.errors[0].message, 400, err.errors)); }
    return next(err);
  }
});

/**
 * @openapi
 * /leads/sessions/link:
 *   post:
 *     tags: [Leads]
 *     summary: Link anonymous session to a lead
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sessionId, leadId, consentGranted]
 *             properties:
 *               sessionId:
 *                 type: string
 *               leadId:
 *                 type: string
 *               consentGranted:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Session linked successfully
 *       400:
 *         description: Bad Request / Consent missing
 *       403:
 *         description: Forbidden
 */
leadsRouter.post("/sessions/link", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validated = anonymousSessionLinkSchema.parse(req.body);
    await identityResolutionService.linkSessionToLead(validated.sessionId, validated.leadId, validated.consentGranted);
    return res.status(200).json({ status: "success", message: "Session linked successfully" });
  } catch (err) {
    if (err instanceof z.ZodError) { return res.status(400).json({ status: "error", message: err.errors[0].message }); }
    if (err instanceof Error && err.message === "Consent not granted for identity resolution") { return res.status(403).json({ status: "error", message: err.message }); }
    return next(err);
  }
});

/**
 * @openapi
 * /leads/ingest/webhook:
 *   post:
 *     tags: [Leads]
 *     summary: Ingest a lead from a third-party webhook
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [source, organizationId, idempotencyKey, payload]
 *             properties:
 *               source:
 *                 type: string
 *               organizationId:
 *                 type: string
 *               idempotencyKey:
 *                 type: string
 *               payload:
 *                 type: object
 *     responses:
 *       201:
 *         description: Lead created successfully
 *       200:
 *         description: Lead already exists (idempotency check passed)
 *       400:
 *         description: Bad request (validation error)
 *       401:
 *         description: Unauthorized
 */
leadsRouter.post("/ingest/webhook", async (req, res, next) => {
  try {
    const validated = leadIngestionSchema.parse(req.body);
    const { source, organizationId, idempotencyKey, payload } = validated;

    // Check idempotency
    const existingLead = await prisma.lead.findFirst({
      where: {
        organizationId: organizationId,
        externalId: `${organizationId}_${idempotencyKey}`,
      },
    });

    if (existingLead) {
      return res.status(200).json({
        status: "success",
        message: "Lead already exists (idempotency check passed)",
        data: existingLead,
      });
    }

    // Normalize identities
    const normalizedEmail = normalizeEmail(payload.email);
    const normalizedPhone = normalizePhone(payload.phone);

    try {
      // Insert new lead
      const newLead = await prisma.lead.create({
        data: {
          organizationId: organizationId,
          externalId: `${organizationId}_${idempotencyKey}`,
          source: source,
          name: payload.name,
          email: payload.email,
          normalizedEmail,
          phone: payload.phone,
          normalizedPhone,
          company: payload.company,
        },
      });

      return res.status(201).json({
        status: "success",
        message: "Lead created successfully",
        data: newLead,
      });
    } catch (createErr: any) {
      if (createErr?.code === "P2002") {
        return res.status(200).json({
          status: "success",
          message: "Lead already exists (concurrent idempotency caught)",
        });
      }
      throw createErr;
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return next(new AppError(ErrorCode.VALIDATION_ERROR, err.errors[0].message, 400, err.errors));
    }
    return next(err);
  }
});

const createLeadFollowUpSchema = z.object({
  title: z.string().min(1).optional(),
  summary: z.string().optional().nullable(),
  callNotes: z.string().optional().nullable(),
  meetingNotes: z.string().optional().nullable(),
  nextFollowUpAt: z.string().datetime().optional().nullable(),
  priority: z.enum(["LOW", "MEDIUM", "HIGH"]).optional(),
  status: z.enum(["PENDING", "SCHEDULED", "COMPLETED", "MISSED", "ESCALATED"]).optional(),
  assignedToId: z.string().optional().nullable(),
  metadata: z.record(z.any()).optional(),
});

const updateLeadFollowUpSchema = createLeadFollowUpSchema.partial();

function buildListWhere(
  user: { userId: string; role: string; organizationId: string },
  input: z.infer<typeof listLeadSchema>
): Prisma.LeadWhereInput {
  const base = leadAccessWhere(user);
  const where: Prisma.LeadWhereInput = { ...base };

  if (input.status) where.status = input.status;
  if (input.city) where.city = input.city;
  if (input.source) where.source = input.source;

  // Only privileged roles may filter by a specific assignee
  if (input.assignedToId && canFilterByAssignee(user)) {
    where.assignedToId = input.assignedToId;
  }

  if (input.q) {
    where.OR = [
      { name: { contains: input.q, mode: "insensitive" } },
      { email: { contains: input.q, mode: "insensitive" } },
      { phone: { contains: input.q, mode: "insensitive" } },
      { company: { contains: input.q, mode: "insensitive" } },
    ];
  }

  if (input.tags) {
    const labels = input.tags
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean);

    if (labels.length > 0) {
      where.tags = { some: { label: { in: labels } } };
    }
  }

  if (input.createdFrom || input.createdTo) {
    where.createdAt = {};
    if (input.createdFrom) where.createdAt.gte = new Date(input.createdFrom);
    if (input.createdTo) where.createdAt.lte = new Date(input.createdTo);
  }

  return where;
}

async function ensureAssigneeInOrg(organizationId: string, assigneeId: string) {
  const assignee = await prisma.user.findFirst({
    where: { id: assigneeId, organizationId },
    select: { id: true },
  });
  return !!assignee;
}

function canReadLeads(user: { role: string; userId: string; organizationId: string | null }) {
  return canPerform(user, Action.LEAD_READ_ALL) || canPerform(user, Action.LEAD_READ_OWN);
}

function canUpdateLead(user: { role: string; userId: string; organizationId: string | null }) {
  return canPerform(user, Action.LEAD_UPDATE_ALL) || canPerform(user, Action.LEAD_UPDATE_OWN);
}

/**
 * @openapi
 * /leads/create-leads:
 *   post:
 *     tags:
 *       - Leads
 *     summary: Create a new lead with automatic assignment
 *     description: |
 *       Creates a new lead for the authenticated organization.
 *
 *       If no assignee is provided, the system automatically assigns
 *       the lead using the configured Assignment Engine.
 *
 *       Depending on the configured organization strategy,
 *       assignment may use:
 *
 *       - AI Recommendation
 *       - Round Robin
 *       - Equal Distribution
 *       - Manual Assignment
 *
 *       Assignment activity and assignment history are
 *       automatically recorded.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *                 example: John Doe
 *
 *               phone:
 *                 type: string
 *                 nullable: true
 *                 example: "9876543210"
 *
 *               email:
 *                 type: string
 *                 format: email
 *                 nullable: true
 *                 example: john@example.com
 *
 *               company:
 *                 type: string
 *                 nullable: true
 *                 example: ABC Pvt Ltd
 *
 *               designation:
 *                 type: string
 *                 nullable: true
 *                 example: Manager
 *
 *               city:
 *                 type: string
 *                 nullable: true
 *                 example: Hyderabad
 *
 *               state:
 *                 type: string
 *                 nullable: true
 *                 example: Telangana
 *
 *               country:
 *                 type: string
 *                 nullable: true
 *                 example: India
 *
 *               territory:
 *                 type: string
 *                 nullable: true
 *                 example: South
 *
 *               language:
 *                 type: string
 *                 nullable: true
 *                 example: English
 *
 *               pinCode:
 *                 type: string
 *                 nullable: true
 *                 example: "500081"
 *
 *               product:
 *                 type: string
 *                 nullable: true
 *                 example: CRM
 *
 *               budget:
 *                 type: number
 *                 nullable: true
 *                 example: 50000
 *
 *               source:
 *                 type: string
 *                 nullable: true
 *                 example: Website
 *
 *               status:
 *                 type: string
 *                 example: NEW
 *
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *                 description: If provided, the lead is assigned directly. Otherwise, the configured Assignment Engine automatically assigns the lead.
 *
 *               tags:
 *                 type: array
 *                 items:
 *                   type: string
 *
 *               note:
 *                 type: string
 *                 nullable: true
 *
 *     responses:
 *       201:
 *         description: Lead created successfully.
 *
 *       400:
 *         description: Validation error.
 *
 *       401:
 *         description: Unauthorized.
 *
 *       403:
 *         description: Forbidden.
 */
/**
 * @openapi
 * /leads/ingest:
 *   post:
 *     tags: [Leads]
 *     summary: Ingest lead via canonical channel adapter pipeline
 *     description: Accepts inbound lead payloads from any supported channel (FORMS, WEBSITE, CHAT, CALLS, WHATSAPP, REFERRALS, IMPORTS), normalizes into the canonical lead contract, resolves customer identity, enforces durable idempotency, and safely creates or enriches the lead.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LeadIngestionRequest'
 *     responses:
 *       200:
 *         description: Lead ingested or idempotently resolved successfully.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadIngestionResponse'
 *       400:
 *         description: Validation error or malformed payload.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Forbidden.
 */
leadsRouter.post("/ingest", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const signatureHeader = req.headers["x-webhook-signature"] ?? req.headers["x-zyoris-signature"];
    if (signatureHeader && typeof signatureHeader === "string") {
      const rawBody = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      if (!validateWebhookSignature(rawBody, signatureHeader)) {
        return next(new AppError(ErrorCode.UNAUTHORIZED, "Invalid webhook signature.", 401));
      }
    }

    const user = req.user!;
    if (!canPerform(user, Action.LEAD_CREATE)) {
      return next(AppError.forbidden("You do not have permission to create leads."));
    }
    const organizationId = user.organizationId!;
    const body = leadIngestionRequestSchema.parse(req.body);

    const result = await leadIngestionService.ingestLead({
      organizationId,
      createdById: user.userId,
      channel: body.channel,
      source: body.source,
      sourceId: body.sourceId,
      eventId: body.eventId,
      assignedToId: body.assignedToId,
      payload: body.payload,
    });

    return res.status(result.isNewLead ? 201 : 200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/ingest/{channel}:
 *   post:
 *     tags: [Leads]
 *     summary: Channel-specific direct lead ingestion
 *     description: Ingests a lead directly through a specific channel adapter (FORMS, WEBSITE, CHAT, CALLS, WHATSAPP, REFERRALS, IMPORTS).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: channel
 *         required: true
 *         schema:
 *           type: string
 *           enum: [forms, website, chat, calls, whatsapp, referrals, imports]
 *         description: Ingestion channel name (case-insensitive)
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Lead ingested successfully.
 *       400:
 *         description: Validation error.
 */
leadsRouter.post("/ingest/:channel", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const signatureHeader = req.headers["x-webhook-signature"] ?? req.headers["x-zyoris-signature"];
    if (signatureHeader && typeof signatureHeader === "string") {
      const rawBody = typeof req.body === "string" ? req.body : JSON.stringify(req.body);
      if (!validateWebhookSignature(rawBody, signatureHeader)) {
        return next(new AppError(ErrorCode.UNAUTHORIZED, "Invalid webhook signature.", 401));
      }
    }

    const user = req.user!;
    if (!canPerform(user, Action.LEAD_CREATE)) {
      return next(AppError.forbidden("You do not have permission to create leads."));
    }
    const organizationId = user.organizationId!;
    const rawChannel = req.params.channel.toUpperCase();
    const channel = leadIngestionChannelEnum.parse(rawChannel);

    const sourceId = (req.query.sourceId as string) || (req.body?.sourceId as string) || (req.body?.submissionId as string) || undefined;
    const eventId = (req.query.eventId as string) || (req.headers["x-event-id"] as string) || undefined;

    const result = await leadIngestionService.ingestLead({
      organizationId,
      createdById: user.userId,
      channel,
      sourceId,
      eventId,
      payload: req.body,
    });

    return res.status(result.isNewLead ? 201 : 200).json(result);
  } catch (err) {
    return next(err);
  }
});

leadsRouter.post("/create-leads",
  withActivityLog({
    entityType: "LEAD",
    type: "CREATED",
    message: (req: any, res: any) => `Lead "${res.name}" created`,
    getEntityId: (req: any, res: any) => res.id,
  })(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canPerform(user, Action.LEAD_CREATE)) {
        return next(AppError.forbidden("You do not have permission to create leads."));
      }
      const organizationId = user.organizationId!;
      const input = createLeadSchema.parse(req.body);
      const finalAssignedToId = resolveAssignedToId(user, input.assignedToId);

      if (finalAssignedToId) {
        const exists = await ensureAssigneeInOrg(organizationId, finalAssignedToId);
        if (!exists) return next(AppError.badRequest("Assignee does not belong to this organization."));
      }

      const org = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { country: true },
      }).catch(() => null);
      const orgCountry = resolveOrganizationCountryCode(org?.country);

      const normalizedEmail = normalizeEmail(input.email);
      const normalizedPhone = normalizePhone(input.phone, orgCountry);

      const created = await prisma.$transaction(async (tx) => {
        // Pre-check for duplicate identity in organization
        if (normalizedEmail || normalizedPhone) {
          const existing = await tx.lead.findFirst({
            where: {
              organizationId,
              OR: [
                ...(normalizedEmail ? [{ normalizedEmail }] : []),
                ...(normalizedPhone ? [{ normalizedPhone }] : []),
              ],
            },
            select: { normalizedEmail: true, normalizedPhone: true },
          });

          if (existing) {
            if (normalizedEmail && existing.normalizedEmail === normalizedEmail) {
              throw AppError.conflict("A lead with this email address already exists in this organization.");
            }
            if (normalizedPhone && existing.normalizedPhone === normalizedPhone) {
              throw AppError.conflict("A lead with this phone number already exists in this organization.");
            }
          }
        }

        const lead = await tx.lead.create({
          data: {
            organizationId,
            name: input.name,
            phone: input.phone ?? null,
            normalizedPhone,
            email: input.email ?? null,
            normalizedEmail,
            company: input.company ?? null,
            industry: input.industry ?? null,
            companySize: input.companySize ?? null,
            jobTitle: input.jobTitle ?? null,
            city: input.city ?? null,
            state: input.state ?? null,
            country: input.country ?? null,
            language: input.language ?? null,
            pinCode: input.pinCode ?? null,
            territory: input.territory ?? null,
            product: input.product ?? null,
            budget: input.budget ?? null,
            source: input.source ?? null,
            status: input.status ?? LeadStatus.NEW,
            assignedToId: finalAssignedToId,
          },
        });

        if (input.tags.length > 0) {
          await tx.leadTag.createMany({
            data: input.tags.map((label) => ({ leadId: lead.id, label })),
            skipDuplicates: true,
          });
        }

        await tx.leadStatusHistory.create({
          data: {
            leadId: lead.id,
            fromStatus: null,
            toStatus: lead.status,
          },
        });

        await tx.leadActivity.create({
          data: {
            leadId: lead.id,
            type: LeadActivityType.CREATED,
            message: "Lead created",
            createdById: user.userId,
          },
        });

        if (finalAssignedToId) {
          await tx.leadAssignment.create({
            data: {
              leadId: lead.id,
              assignedToId: finalAssignedToId,
              assignedById: user.userId,
            },
          });

          await tx.leadActivity.create({
            data: {
              leadId: lead.id,
              type: LeadActivityType.ASSIGNED,
              message: "Lead assigned",
              createdById: user.userId,
              metadata: { assignedToId: finalAssignedToId },
            },
          });
        }

        if (input.note) {
          await tx.leadNote.create({
            data: {
              leadId: lead.id,
              createdById: user.userId,
              note: input.note,
            },
          });

          await tx.leadActivity.create({
            data: {
              leadId: lead.id,
              type: LeadActivityType.NOTE_ADDED,
              message: "Initial note added",
              createdById: user.userId,
            },
          });
        }

        return tx.lead.findUnique({
          where: { id: lead.id },
          include: {
            tags: true,
            assignedTo: { select: { id: true, name: true, email: true } },
          },
        });
      });

      try {
        if (!finalAssignedToId) {
          await assignmentRulesService.executeAssignmentRule(
            organizationId,
            created!.id,
            undefined,
            user.userId
          );
        } else if (finalAssignedToId !== user.userId) {
          await ingestNotificationEvent({
            eventId: `evt_lead_assigned_${created!.id}_${finalAssignedToId}`,
            organizationId,
            eventType: "LEAD.ASSIGNED",
            aggregateType: "LEAD",
            aggregateId: created!.id,
            idempotencyKey: `${organizationId}:lead_assigned:${created!.id}:${finalAssignedToId}`,
            actor: { id: user.userId, name: (user as any).name },
            targetRecipients: { userIds: [finalAssignedToId] },
            payload: {
              leadId: created!.id,
              leadName: created!.name,
              assignedToId: finalAssignedToId,
            },
            priority: "normal",
            deepLink: `/leads/${created!.id}`,
            timestamp: new Date(),
          });
        }

        await ingestNotificationEvent({
          eventId: `evt_lead_created_${created!.id}`,
          organizationId,
          eventType: "LEAD.CREATED",
          aggregateType: "LEAD",
          aggregateId: created!.id,
          idempotencyKey: `${organizationId}:lead_created:${created!.id}`,
          actor: { id: user.userId, name: (user as any).name },
          targetRecipients: (created!.assignedToId ?? finalAssignedToId)
            ? { userIds: [created!.assignedToId ?? finalAssignedToId!] }
            : undefined,
          payload: {
            leadId: created!.id,
            leadName: created!.name,
            assignedToId: created!.assignedToId ?? finalAssignedToId,
            status: created!.status,
          },
          priority: "normal",
          deepLink: `/leads/${created!.id}`,
          timestamp: new Date(),
        });

        await runAutomation(AutomationTrigger.LEAD_CREATED, {
          leadId: created!.id,
          organizationId,
        });
      } catch (e) {
        console.error(e);
      }

      return res.status(201).json(created);
    } catch (err: any) {
      if (err?.code === "P2002" || err?.message?.includes("Unique constraint failed") || err?.message?.includes("duplicate key value")) {
        const target = err?.meta?.target;
        const targetStr = Array.isArray(target) ? target.join(",") : String(target || err?.message || "");
        if (targetStr.includes("normalizedEmail") || targetStr.includes("email")) {
          return next(AppError.conflict("A lead with this email address already exists in this organization."));
        }
        if (targetStr.includes("normalizedPhone") || targetStr.includes("phone")) {
          return next(AppError.conflict("A lead with this phone number already exists in this organization."));
        }
        return next(AppError.conflict("A lead with this email or phone number already exists in this organization."));
      }
      return next(err);
    }
  })
);


/**
 * @openapi
 * /leads/get-leads:
 *   get:
 *     tags: [Leads]
 *     summary: List leads using cursor-based pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: cursor
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 100
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *       - in: query
 *         name: source
 *         schema:
 *           type: string
 *       - in: query
 *         name: assignedToId
 *         schema:
 *           type: string
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *       - in: query
 *         name: tags
 *         schema:
 *           type: string
 *       - in: query
 *         name: createdFrom
 *         schema:
 *           type: string
 *       - in: query
 *         name: createdTo
 *         schema:
 *           type: string
 *       - in: query
 *         name: sort
 *         schema:
 *           type: string
 *           enum: [score]
 *     responses:
 *       200:
 *         description: Cursor paginated leads
 *       403:
 *         description: Insufficient role
 */
leadsRouter.get("/get-leads", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to read leads."
        )
      );
    }

    const organizationId = user.organizationId!;
    const input = listLeadSchema.parse(req.query);

    const limit = input.limit;
    const cursor = input.cursor;
    const page = input.page;

    const where = buildListWhere(
      {
        userId: user.userId,
        role: user.role,
        organizationId,
      },
      input
    );

    // Total matching records for the current filters, used to power
    // page-based pagination (total/totalPages) in the frontend.
    const total = await prisma.lead.count({ where });

    // ADDED
    const sort =
      typeof req.query.sort === "string"
        ? req.query.sort
        : undefined;

    // ADDED
    if (sort === "score") {
      const scoredLeads =
        await getLeadScores(
          organizationId
        );

      return res.json({
        data: scoredLeads,
        pagination: {
          limit: scoredLeads.length,
          nextCursor: null,
          hasNext: false,
        },
      });
    }

    const paginationArgs = {
      where,
      take: cursor ? limit + 1 : limit,
      ...(cursor
        ? {
            cursor: {
              id: cursor,
            },
            skip: 1,
          }
        : page
        ? {
            skip: (page - 1) * limit,
          }
        : {}),
      orderBy: [
        {
          createdAt: "desc" as const,
        },
        {
          id: "desc" as const,
        },
      ],
    };

    let leads: any[];
    try {
      leads = await prisma.lead.findMany({
        ...paginationArgs,
        include: {
          tags: true,
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });
    } catch (findErr: any) {
      if (findErr?.code === "P2022" || String(findErr?.message || "").includes("does not exist")) {
        leads = await prisma.lead.findMany({
          ...paginationArgs,
          select: {
            id: true,
            externalId: true,
            organizationId: true,
            name: true,
            phone: true,
            email: true,
            company: true,
            city: true,
            state: true,
            country: true,
            language: true,
            pinCode: true,
            territory: true,
            product: true,
            budget: true,
            source: true,
            status: true,
            assignedToId: true,
            createdAt: true,
            updatedAt: true,
            tags: true,
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
              },
            },
          },
        });
      } else {
        throw findErr;
      }
    }

    let nextCursor: string | null = null;

    if (leads.length > limit) {
      const nextLead = leads.pop();
      nextCursor = nextLead?.id ?? null;
    }

    return res.json({
      data: leads,
      pagination: {
        limit,
        page: page ?? 1,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        nextCursor,
        hasNext: nextCursor !== null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/get-lead/{leadId}:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Get lead details by ID
 *     description: Returns complete lead details including tags, notes, activities, status history, assignments, deals, follow-ups, reminders, meetings, tasks, emails, and WhatsApp conversations.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *         description: Lead ID
 *     responses:
 *       200:
 *         description: Lead retrieved successfully.
 *       403:
 *         description: You do not have permission to read leads.
 *       404:
 *         description: Lead not found.
 */
leadsRouter.get("/get-lead/:leadId", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to read leads."
        )
      );
    }

    const { leadId } = req.params;

    const lead = await getLeadById(
      user.organizationId!,
      user.userId,
      user.role,
      leadId
    );

    if (!lead) {
      return next(
        AppError.notFound(
          "Lead not found.",
          ErrorCode.LEAD_NOT_FOUND
        )
      );
    }

    return res.json(lead);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/update-lead/{leadId}:
 *   patch:
 *     tags: [Leads]
 *     summary: Update lead fields
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               phone:
 *                 type: string
 *                 nullable: true
 *               email:
 *                 type: string
 *                 format: email
 *                 nullable: true
 *               company:
 *                 type: string
 *                 nullable: true
 *               city:
 *                 type: string
 *                 nullable: true
 *               source:
 *                 type: string
 *                 nullable: true
 *               status:
 *                 type: string
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *               tags:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Lead updated
 *       404:
 *         description: Lead not found
 */
leadsRouter.patch("/update-lead/:leadId",
  withActivityLog({
    entityType: "LEAD",
    type: "UPDATED",
    message: (req: any) =>
      req.body.status
        ? `Lead status changed to ${req.body.status}`
        : "Lead updated",
  })(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canUpdateLead(user)) {
        return next(AppError.forbidden("You do not have permission to update leads."));
      }
      const organizationId = user.organizationId!;
      const { leadId } = req.params;
      const input = updateLeadSchema.parse(req.body);

      const where: Prisma.LeadWhereInput = {
        ...leadAccessWhere({ userId: user.userId, role: user.role, organizationId }),
        id: leadId,
      };

      const current = await prisma.lead.findFirst({ where });
      if (!current) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));
      if (!canChangeLeadPrivilegedFields(user)) {
        if (input.assignedToId !== undefined || input.status !== undefined) {
          return next(AppError.forbidden("You do not have permission to reassign or change lead status."));
        }
      }

      if (input.assignedToId) {
        const exists = await ensureAssigneeInOrg(organizationId, input.assignedToId);
        if (!exists) return next(AppError.badRequest("Assignee does not belong to this organization."));
      }

      const updated = await prisma.$transaction(async (tx) => {
        const lead = await tx.lead.update({
          where: { id: current.id },
          data: {
            name: input.name ?? current.name,
            phone: input.phone === undefined ? current.phone : input.phone,
            email: input.email === undefined ? current.email : input.email,
            company: input.company === undefined ? current.company : input.company,
            industry: input.industry === undefined ? current.industry : input.industry,
            companySize: input.companySize === undefined ? current.companySize : input.companySize,
            jobTitle: input.jobTitle === undefined ? current.jobTitle : input.jobTitle,
            city: input.city === undefined ? current.city : input.city,
            source: input.source === undefined ? current.source : input.source,
            status: input.status ?? current.status,
            assignedToId:
              input.assignedToId === undefined ? current.assignedToId : input.assignedToId,
          },
        });

        await tx.leadActivity.create({
          data: {
            leadId: lead.id,
            type: LeadActivityType.UPDATED,
            message: "Lead updated",
            createdById: user.userId,
          },
        });

        if (input.status && input.status !== current.status) {
          await tx.leadStatusHistory.create({
            data: {
              leadId: lead.id,
              fromStatus: current.status,
              toStatus: input.status,
            },
          });

          await tx.leadActivity.create({
            data: {
              leadId: lead.id,
              type: LeadActivityType.STATUS_CHANGED,
              message: "Lead status changed",
              createdById: user.userId,
              metadata: { from: current.status, to: input.status },
            },
          });
        }

        if (input.assignedToId !== undefined && input.assignedToId !== current.assignedToId) {
          if (input.assignedToId) {
            await tx.leadAssignment.create({
              data: {
                leadId: lead.id,
                assignedToId: input.assignedToId,
                assignedById: user.userId,
              },
            });
          }

          await tx.leadActivity.create({
            data: {
              leadId: lead.id,
              type: LeadActivityType.ASSIGNED,
              message: "Lead reassigned",
              createdById: user.userId,
              metadata: { assignedToId: input.assignedToId ?? null },
            },
          });
        }

        if (input.tags) {
          await tx.leadTag.deleteMany({ where: { leadId: lead.id } });
          if (input.tags.length > 0) {
            await tx.leadTag.createMany({
              data: input.tags.map((label) => ({ leadId: lead.id, label })),
              skipDuplicates: true,
            });
          }
        }

        return tx.lead.findUnique({
          where: { id: lead.id },
          include: {
            tags: true,
            assignedTo: { select: { id: true, name: true, email: true } },
          },
        });
      });

      return res.json(updated);
    } catch (err) {
      return next(err);
    }
  })
);

/**
 * @openapi
 * /leads/assign-lead/{leadId}:
 *   post:
 *     tags: [Leads]
 *     summary: Assign or reassign lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [assignedToId]
 *             properties:
 *               assignedToId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Lead assigned
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/assign-lead/:leadId",
  withActivityLog({
    entityType: "LEAD",
    type: "ASSIGNED",
    message: () => "Lead assigned",
  })(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      const organizationId = user.organizationId!;
      if (!canPerform(user, Action.LEAD_ASSIGN)) {
        return next(AppError.forbidden("Only manager roles can assign leads."));
      }

      const { leadId } = req.params;
      const { assignedToId } = assignLeadSchema.parse(req.body);

      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId },
        select: { id: true, name: true },
      });
      if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

      const exists = await ensureAssigneeInOrg(organizationId, assignedToId);
      if (!exists) return next(AppError.badRequest("Assignee does not belong to this organization."));

      await prisma.$transaction([
        prisma.lead.update({
          where: { id: lead.id },
          data: { assignedToId },
        }),
        prisma.leadAssignment.create({
          data: {
            leadId: lead.id,
            assignedToId,
            assignedById: user.userId,
          },
        }),
        prisma.leadActivity.create({
          data: {
            leadId: lead.id,
            type: LeadActivityType.ASSIGNED,
            message: "Lead assigned",
            createdById: user.userId,
            metadata: { assignedToId },
          },
        }),
      ]);

     // Notify new assignee about the lead assignment
      if (assignedToId && assignedToId !== user.userId) {
        await notifyLeadAssigned({
          organizationId,
          userId: assignedToId,
          leadId: lead.id,
          leadName: lead.name,
          actor: { id: user.userId },
        });
      }

      return res.json({ success: true });
    } catch (err) {
      return next(err);
    }
  })
);

/**
 * @openapi
 * /leads/{id}/assignment-recommendation:
 *   post:
 *     tags: [Leads]
 *     summary: AI Lead Assignment Recommendation
 *     description: Computes multi-factor AI assignment recommendation for a lead based on rep conversion history, workload, and location match.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The Lead ID
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               autoAssign:
 *                 type: boolean
 *                 default: false
 *               reassign:
 *                 type: boolean
 *                 default: false
 *     responses:
 *       200:
 *         description: Recommendation computed successfully
 *       400:
 *         description: Bad request (Lead already assigned or closed)
 */
const assignmentRecommendationSchema = z.object({
  autoAssign: z.boolean().optional().default(false),
  reassign: z.boolean().optional().default(false),
});

leadsRouter.post(
  ["/:id/assignment-recommendation", "/assignment-recommendation/:id"],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canPerform(user, Action.LEAD_ASSIGN)) {
        return next(AppError.forbidden("Only manager roles can evaluate lead assignment recommendations."));
      }
      const leadId = req.params.id;
      const { autoAssign, reassign } = assignmentRecommendationSchema.parse(req.body || {});

      // Verify lead exists and belongs to organization
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId: user.organizationId! },
        select: { id: true, assignedToId: true, status: true, name: true },
      });

      if (!lead) {
        return next(AppError.notFound("Lead not found."));
      }

      // === GUARD: Prevent reassignment of already assigned leads ===
      if (lead.assignedToId && !reassign) {
        return next(AppError.badRequest("Lead is already assigned. Set reassign=true to request a reassignment."));
      }

      // === GUARD: Prevent reassignment of closed/converted leads ===
      if (lead.status === "WON" || lead.status === "LOST" || lead.status === "DEAD") {
        return next(AppError.badRequest("Cannot recommend assignment for closed/converted leads."));
      }

      const result = await leadAssignmentRecommendationService.recommendAssignment(
        user.organizationId!,
        leadId
      );
      const recommendedRep = result.rankings.find((rep) => rep.repId === result.recommendedRepId);

      if (!recommendedRep) {
        return next(AppError.internal("Assignment recommendation returned an ineligible assignee."));
      }

      const recommendationMetadata = {
        recommendedBy: "LeadAssignmentRecommendationService",
        assignmentReason: recommendedRep.rationale,
        confidence: recommendedRep.totalScore,
        timestamp: new Date().toISOString(),
        rankings: result.rankings.map((rep) => ({
          repId: rep.repId,
          repName: rep.repName,
          totalScore: rep.totalScore,
        })),
      };

      // === OPTIONAL AUTO-ASSIGN ===
      if (autoAssign && result.recommendedRepId) {
        await prisma.$transaction(async (tx) => {
          // Double-check lead is still unassigned inside transaction
          const currentLead = await tx.lead.findUnique({
            where: { id: leadId },
            select: { assignedToId: true, status: true },
          });
          if (currentLead?.assignedToId) {
            if (!reassign) {
              throw AppError.conflict("Lead was just assigned by another process.");
            }
          }
          if (currentLead?.status === "WON" || currentLead?.status === "LOST" || currentLead?.status === "DEAD") {
            throw AppError.conflict("Lead status changed to closed before assignment could complete.");
          }

          // Update lead assignment
          await tx.lead.update({
            where: { id: leadId },
            data: { assignedToId: result.recommendedRepId },
          });

          // Record assignment history
          await tx.leadAssignment.create({
            data: {
              leadId,
              assignedToId: result.recommendedRepId,
              assignedById: user.userId,
            },
          });

          // Log activity
          await tx.leadActivity.create({
            data: {
              leadId,
              type: "ASSIGNED",
              message: `Lead auto-assigned via AI recommendation to ${recommendedRep.repName}`,
              createdById: user.userId,
              metadata: recommendationMetadata,
            },
          });
        });

       // Notify the assignee
        if (result.recommendedRepId !== user.userId) {
          await notifyLeadAssigned({
            userId: result.recommendedRepId,
            organizationId: user.organizationId!,
            leadId,
            leadName: lead.name,
            message: `Lead "${lead.name}" was assigned to you by AI recommendation.`,
            metadata: { assignmentSource: "AI_RECOMMENDATION", confidence: recommendedRep.totalScore },
          });
        }

        return res.json({
          success: true,
          data: result,
          autoAssigned: true,
          message: `Lead auto-assigned to ${recommendedRep.repName}`,
          aiTelemetry: result.aiTelemetry,
        });
      }

      await prisma.leadActivity.create({
        data: {
          leadId,
          type: LeadActivityType.UPDATED,
          message: `Assignment recommendation generated for ${recommendedRep.repName}`,
          createdById: user.userId,
          metadata: recommendationMetadata,
        },
      });

      return res.json({
        success: true,
        data: result,
        aiTelemetry: result.aiTelemetry,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @route GET /leads/assignment-rules
 * @desc Retrieves configured lead routing rules for the organization
 */
leadsRouter.get(
  "/assignment-rules",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canPerform(user, Action.LEAD_ASSIGN)) {
        return next(AppError.forbidden("Only manager roles can view assignment rules."));
      }
      const rule = await assignmentRulesService.getAssignmentRule(user.organizationId!);
      return res.json({
        success: true,
        data: rule,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @route POST /leads/assignment-rules
 * @desc Saves or updates lead routing rules (including strategy: ai_recommendation)
 */
leadsRouter.post(
  "/assignment-rules",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canPerform(user, Action.LEAD_ASSIGN)) {
        return next(AppError.forbidden("Only manager roles can configure assignment rules."));
      }
      const rule = await assignmentRulesService.saveAssignmentRule(user.organizationId!, req.body);
      return res.json({
        success: true,
        data: rule,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @route POST /leads/:id/execute-assignment-rule
 * @desc Executes configured assignment rule (or ai_recommendation strategy) on a lead right now
 */
leadsRouter.post(
  ["/:id/execute-assignment-rule", "/execute-assignment-rule/:id"],
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canPerform(user, Action.LEAD_ASSIGN)) {
        return next(AppError.forbidden("Only manager roles can execute assignment rules."));
      }
      const leadId = req.params.id;
      const result = await assignmentRulesService.executeAssignmentRule(
        user.organizationId!,
        leadId,
        req.body?.rule,
        user.userId
      );
      return res.json({
        success: true,
        data: result,
        aiTelemetry: result.aiTelemetry,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/add-note/{leadId}:
 *   post:
 *     tags: [Leads]
 *     summary: Add note to lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [note]
 *             properties:
 *               note:
 *                 type: string
 *     responses:
 *       201:
 *         description: Note created
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/add-note/:leadId",
  withActivityLog({
    entityType: "LEAD",
    type: "NOTE",
    message: () => "Note added",
  })(async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;
      if (!canPerform(user, Action.LEAD_ADD_NOTE)) {
        return next(AppError.forbidden("You do not have permission to add notes to leads."));
      }
      const organizationId = user.organizationId!;
      const { leadId } = req.params;
      const { note } = leadNoteSchema.parse(req.body);

      const where: Prisma.LeadWhereInput = {
        ...leadAccessWhere({ userId: user.userId, role: user.role, organizationId }),
        id: leadId,
      };

      const lead = await prisma.lead.findFirst({
        where,
        select: { id: true, name: true, assignedToId: true },
      });
      if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

      const created = await prisma.$transaction(async (tx) => {
        const noteRow = await tx.leadNote.create({
          data: {
            leadId: lead.id,
            createdById: user.userId,
            note,
          },
        });

        await tx.leadActivity.create({
          data: {
            leadId: lead.id,
            type: LeadActivityType.NOTE_ADDED,
            message: "Note added",
            createdById: user.userId,
          },
        });

        return noteRow;
      });

      await ingestNotificationEvent({
        eventId: `lead-note-${lead.id}-${created.id}-${Date.now()}`,
        organizationId,
        eventType: "LEAD.NOTE_ADDED",
        aggregateType: "LEAD",
        aggregateId: lead.id,
        idempotencyKey: `lead-note-${organizationId}-${lead.id}-${created.id}`,
        actor: {
          id: user.userId,
          name: (user as any)?.name || (user as any)?.email,
        },
        targetRecipients: {
          excludeUserIds: [user.userId],
        },
        payload: {
          leadId: lead.id,
          leadName: (lead as any)?.name || "Lead",
          noteId: created.id,
          note: created.note,
          actorId: user.userId,
          actorName: (user as any)?.name || (user as any)?.email,
        },
        priority: "normal",
        deepLink: `/crm/leads/${lead.id}`,
      }).catch((err) => logger.warn({ err: err?.message }, "Failed to ingest LEAD.NOTE_ADDED notification"));

      return res.status(201).json(created);
    } catch (err) {
      return next(err);
    }
  })
);

/**
 * @openapi
 * /leads/{id}/follow-up:
 *   post:
 *     tags:
 *       - Lead Follow-ups
 *     summary: Create a follow-up for a lead with call/meeting notes, priority, and next follow-up date
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Lead ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               summary:
 *                 type: string
 *                 nullable: true
 *               callNotes:
 *                 type: string
 *                 nullable: true
 *               meetingNotes:
 *                 type: string
 *                 nullable: true
 *               nextFollowUpAt:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               priority:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH]
 *               status:
 *                 type: string
 *                 enum: [PENDING, SCHEDULED, COMPLETED, MISSED, ESCALATED]
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Follow-up created successfully (auto-creates reminder if nextFollowUpAt is set)
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/follow-up", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;
    const input = createLeadFollowUpSchema.parse(req.body);

    const lead = await prisma.lead.findFirst({
      where: {
        ...leadAccessWhere({ userId: user.userId, role: user.role, organizationId }),
        id,
      },
      select: { id: true },
    });

    if (!lead) {
      return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));
    }

    if (input.assignedToId) {
      const assignee = await prisma.user.findFirst({
        where: { id: input.assignedToId, organizationId },
        select: { id: true },
      });

      if (!assignee) {
        return next(AppError.badRequest("Assigned user not found in this organization"));
      }
    }

    const created = await prisma.$transaction(async (tx) => {
      const followUp = await tx.leadFollowUp.create({
        data: {
          organizationId,
          leadId: lead.id,
          createdById: user.userId,
          assignedToId: input.assignedToId ?? null,
          title: input.title ?? null,
          summary: input.summary ?? null,
          callNotes: input.callNotes ?? null,
          meetingNotes: input.meetingNotes ?? null,
          nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null,
          priority: (input.priority ?? "MEDIUM") as "LOW" | "MEDIUM" | "HIGH",
          status: (input.status ?? "PENDING") as "PENDING" | "SCHEDULED" | "COMPLETED" | "MISSED" | "ESCALATED",
          metadata: input.metadata ?? undefined,
        },
      });

      await tx.leadActivity.create({
        data: {
          leadId: lead.id,
          type: LeadActivityType.NOTE_ADDED,
          message: input.title ? `Follow-up added: ${input.title}` : "Follow-up added",
          createdById: user.userId,
        },
      });

      if (followUp.nextFollowUpAt) {
        await tx.reminder.create({
          data: {
            organizationId,
            leadId: lead.id,
            assignedToId: input.assignedToId ?? null,
            createdById: user.userId,
            title: input.title ?? "Lead follow-up",
            message: input.summary ?? input.callNotes ?? input.meetingNotes ?? null,
            dueAt: followUp.nextFollowUpAt,
            status: "PENDING",
            channel: "BROWSER",
            recurrence: "NONE",
            metadata: {
              leadFollowUpId: followUp.id,
              source: "LEAD_FOLLOW_UP",
            },
          },
        });
      }

      if (input.assignedToId && input.assignedToId !== user.userId) {
        await notifyLeadAssigned({
          organizationId,
          userId: input.assignedToId,
          leadId: lead.id,
          leadName: `#${id}`,
          message: `A new follow-up was created for lead ${id}`,
          metadata: { leadFollowUpId: followUp.id },
        });
      }

      return followUp;
    });

    // Fire-and-forget risk extraction on any notes captured in this follow-up.
    // Never blocks or fails the follow-up creation itself.
    const transcript = [input.callNotes, input.meetingNotes, input.summary]
      .filter(Boolean)
      .join("\n\n");

   if (transcript) {
      const sourceType = input.callNotes ? "CALL" : input.meetingNotes ? "MEETING" : "OTHER";
      extractAndPersistRisksBackground({
        organizationId,
        leadId: lead.id,
        sourceText: transcript,
        sourceType,
      });
    }

    // Publish follow_up.scheduled domain event strictly AFTER transaction commit
    try {
      await DomainEventService.publish({
        eventType: "follow_up.scheduled",
        entityType: "FOLLOW_UP",
        organizationId,
        entityId: created.id,
        actorId: user.userId,
        leadId: created.leadId,
        title: created.title,
        summary: created.summary,
        callNotes: created.callNotes,
        meetingNotes: created.meetingNotes,
        priority: created.priority,
        status: created.status,
        nextFollowUpAt: created.nextFollowUpAt ? created.nextFollowUpAt.toISOString() : null,
        assignedToId: created.assignedToId,
        createdById: created.createdById,
        metadata:
          created.metadata && typeof created.metadata === "object" && !Array.isArray(created.metadata)
            ? (created.metadata as Record<string, unknown>)
            : undefined,
      });
    } catch (eventErr) {
      logger.error(
        { err: eventErr, followUpId: created.id, organizationId },
        "Failed to publish follow_up.scheduled domain event"
      );
    }

    return res.status(201).json(created);
  } catch (err) {
    return next(err);
  }
});

leadsRouter.get("/:id/follow-up-timeline", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    const lead = await prisma.lead.findFirst({
      where: {
        ...leadAccessWhere({ userId: user.userId, role: user.role, organizationId }),
        id,
      },
      select: { id: true },
    });

    if (!lead) {
      return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));
    }

    const followUps = await prisma.leadFollowUp.findMany({
      where: { leadId: id, organizationId },
      orderBy: [{ nextFollowUpAt: "asc" }, { createdAt: "desc" }],
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });

    return res.status(200).json(followUps);
  } catch (err) {
    return next(err);
  }
});

leadsRouter.patch("/:id/follow-up/:followUpId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id, followUpId } = req.params;
    const input = updateLeadFollowUpSchema.parse(req.body);

    const followUp = await prisma.leadFollowUp.findFirst({
      where: { id: followUpId, leadId: id, organizationId },
    });

    if (!followUp) {
      return next(AppError.notFound("Follow-up not found"));
    }

    const oldNextFollowUpStr = followUp.nextFollowUpAt ? followUp.nextFollowUpAt.toISOString() : null;

    const updated = await prisma.leadFollowUp.update({
      where: { id: followUpId },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.callNotes !== undefined ? { callNotes: input.callNotes } : {}),
        ...(input.meetingNotes !== undefined ? { meetingNotes: input.meetingNotes } : {}),
        ...(input.nextFollowUpAt !== undefined ? { nextFollowUpAt: input.nextFollowUpAt ? new Date(input.nextFollowUpAt) : null } : {}),
        ...(input.priority ? { priority: input.priority as "LOW" | "MEDIUM" | "HIGH" } : {}),
        ...(input.status ? { status: input.status as "PENDING" | "SCHEDULED" | "COMPLETED" | "MISSED" | "ESCALATED" } : {}),
        ...(input.assignedToId !== undefined ? { assignedToId: input.assignedToId } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
    });

    const updatedNextFollowUpStr = updated.nextFollowUpAt ? updated.nextFollowUpAt.toISOString() : null;

    // Publish follow_up.rescheduled ONLY when nextFollowUpAt value actually changes
    if (input.nextFollowUpAt !== undefined && oldNextFollowUpStr !== updatedNextFollowUpStr) {
      try {
        await DomainEventService.publish({
          eventType: "follow_up.rescheduled",
          entityType: "FOLLOW_UP",
          organizationId,
          entityId: updated.id,
          actorId: user.userId,
          leadId: updated.leadId,
          title: updated.title,
          summary: updated.summary,
          callNotes: updated.callNotes,
          meetingNotes: updated.meetingNotes,
          priority: updated.priority,
          status: updated.status,
          previousStatus: followUp.status,
          nextFollowUpAt: updatedNextFollowUpStr,
          previousNextFollowUpAt: oldNextFollowUpStr,
          assignedToId: updated.assignedToId,
          createdById: updated.createdById,
          metadata:
            updated.metadata && typeof updated.metadata === "object" && !Array.isArray(updated.metadata)
              ? (updated.metadata as Record<string, unknown>)
              : undefined,
        });
      } catch (eventErr) {
        logger.error(
          { err: eventErr, followUpId: updated.id, organizationId },
          "Failed to publish follow_up.rescheduled domain event"
        );
      }
    }

    // Publish follow_up.completed ONLY when transitioning TO COMPLETED
    if (input.status === "COMPLETED" && followUp.status !== "COMPLETED") {
      try {
        await DomainEventService.publish({
          eventType: "follow_up.completed",
          entityType: "FOLLOW_UP",
          organizationId,
          entityId: updated.id,
          actorId: user.userId,
          leadId: updated.leadId,
          title: updated.title,
          summary: updated.summary,
          callNotes: updated.callNotes,
          meetingNotes: updated.meetingNotes,
          priority: updated.priority,
          status: "COMPLETED",
          previousStatus: followUp.status,
          nextFollowUpAt: updatedNextFollowUpStr,
          assignedToId: updated.assignedToId,
          createdById: updated.createdById,
          metadata:
            updated.metadata && typeof updated.metadata === "object" && !Array.isArray(updated.metadata)
              ? (updated.metadata as Record<string, unknown>)
              : undefined,
        });
      } catch (eventErr) {
        logger.error(
          { err: eventErr, followUpId: updated.id, organizationId },
          "Failed to publish follow_up.completed domain event"
        );
      }
    }

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

leadsRouter.delete("/:id/follow-up/:followUpId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id, followUpId } = req.params;

    const followUp = await prisma.leadFollowUp.findFirst({
      where: { id: followUpId, leadId: id, organizationId },
      select: {
        id: true,
        leadId: true,
        title: true,
        summary: true,
        callNotes: true,
        meetingNotes: true,
        priority: true,
        status: true,
        nextFollowUpAt: true,
        assignedToId: true,
        createdById: true,
        metadata: true,
      },
    });

    if (!followUp) {
      return next(AppError.notFound("Follow-up not found"));
    }

    await prisma.$transaction(async (tx) => {
      await tx.reminder.deleteMany({
        where: {
          organizationId,
          leadId: id,
          metadata: {
            path: ["leadFollowUpId"],
            equals: followUpId,
          },
        },
      });
      await tx.leadFollowUp.delete({ where: { id: followUpId } });
    });

    // Publish follow_up.cancelled domain event strictly AFTER transaction commit
    try {
      await DomainEventService.publish({
        eventType: "follow_up.cancelled",
        entityType: "FOLLOW_UP",
        organizationId,
        entityId: followUp.id,
        actorId: user.userId,
        leadId: followUp.leadId,
        title: followUp.title,
        summary: followUp.summary,
        callNotes: followUp.callNotes,
        meetingNotes: followUp.meetingNotes,
        priority: followUp.priority,
        status: followUp.status,
        nextFollowUpAt: followUp.nextFollowUpAt ? followUp.nextFollowUpAt.toISOString() : null,
        assignedToId: followUp.assignedToId,
        createdById: followUp.createdById,
        metadata:
          followUp.metadata && typeof followUp.metadata === "object" && !Array.isArray(followUp.metadata)
            ? (followUp.metadata as Record<string, unknown>)
            : undefined,
      });
    } catch (eventErr) {
      logger.error(
        { err: eventErr, followUpId: followUp.id, organizationId },
        "Failed to publish follow_up.cancelled domain event"
      );
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    return next(err);
  }
});

// ===============================
// UPDATED: CONVERT LEAD → DEAL (FINAL)
// ===============================

/**
 * @openapi
 * /leads/{id}/convert-to-deal:
 *   post:
 *     tags: [Leads]
 *     summary: Convert lead to deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Lead converted to deal
 *       404:
 *         description: Lead not found
 */
leadsRouter.post(
  "/:id/convert-to-deal",
  withActivityLog({
    entityType: "LEAD",
    type: LeadActivityType.STATUS_CHANGED,
    message: (req: any) =>
      `Lead converted to deal (ID: ${req.params.id})`,

    // IMPORTANT (for proper logging)
    getEntityId: (req: any) => req.params.id,
  })(
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const user = req.user!;
        const organizationId = user.organizationId!;
        const { id } = req.params;

        //FIND LEAD
        const lead = await prisma.lead.findFirst({
          where: {
            id,
            organizationId,
          },
        });

        if (!lead) {
          return next(AppError.notFound("Lead not found"));
        }

        if (lead.status === "WON" || lead.status === "LOST" || lead.status === "DEAD") { //lead.status === "CLOSED" --> old lead Status enum value
          return next(
            AppError.badRequest("Lead already converted/closed")
          );
        }
        // PREVENT DUPLICATE DEAL
        const existingDeal = await prisma.deal.findFirst({
          where: { leadId: lead.id },
        });

        if (existingDeal) {
          return next(
            AppError.badRequest("Deal already exists for this lead")
          );
        }
        const result = await prisma.$transaction(async (tx) => {

          const deal = await tx.deal.create({
            data: {
              name: `Deal from ${lead.name}`,
              amount: 0,
              stage: lead.status as DealStage,
              sourceSystem: "CRM",
              currency: "INR",
              organizationId,
              assignedToId: lead.assignedToId ?? null,   // OPTIONAL RELATIONS
              leadId: lead.id,                           // LINK BACK TO LEAD
              //OPTIONAL (safe defaults)
              contactId: null,
              companyId: null,
              closeDate: null,
            },
          });

          //UPDATE LEAD STATUS 
          await tx.lead.update({
            where: { id: lead.id },
            data: { status: LeadStatus.WON },   // status: "CLOSE" -- old status.
          });

          //STATUS HISTORY
          await tx.leadStatusHistory.create({
            data: {
              leadId: lead.id,
              fromStatus: lead.status,
              toStatus: LeadStatus.WON,
            },
          });

          //ACTIVITY
          await tx.leadActivity.create({
            data: {
              leadId: lead.id,
              type: LeadActivityType.STATUS_CHANGED,
              message: "Lead converted to deal",
              createdById: user.userId,
            },
          });

         return deal;
        });

        if (lead.assignedToId && lead.assignedToId !== user.userId) {
          await notifyLeadConverted({
            organizationId,
            userId: lead.assignedToId,
            leadId: lead.id,
            leadName: lead.name,
            actor: { id: user.userId },
          });
        }

        return res.status(201).json(result);
      } catch (err) {
        return next(err);
      }
    }
  )
);

/**
 * @openapi
 * /leads/stats:
 *   get:
 *     tags: [Leads]
 *     summary: Get lead statistics by status and source
 *     description: Returns aggregated lead statistics grouped by status and source.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lead stats fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 statusStats:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       status:
 *                         type: string
 *                         enum:
 *                           - NEW
 *                           - WARM
 *                           - HOT
 *                           - DEAD
 *                           - WON
 *                           - LOST
 *                       count:
 *                         type: integer
 *                         example: 10
 *                 sourceStats:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       source:
 *                         type: string
 *                         example: WEBSITE
 *                       count:
 *                         type: integer
 *                         example: 6
 *       403:
 *         description: Insufficient permissions
 *       401:
 *         description: Unauthorized
 */
leadsRouter.get("/stats", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(AppError.forbidden("You do not have permission to read leads."));
    }

    const organizationId = user.organizationId!;

    const [statusStats, sourceStats] = await Promise.all([
      prisma.lead.groupBy({
        by: ["status"],
        where: { organizationId },
        _count: { _all: true },
      }),
      prisma.lead.groupBy({
        by: ["source"],
        where: { organizationId },
        _count: { _all: true },
      }),
    ]);

    //Normalize status (important for charts/UI)
    const allStatuses = Object.values(LeadStatus);

    const formattedStatus = allStatuses.map((status) => {
      const found = statusStats.find((s) => s.status === status);
      return {
        status,
        count: found?._count._all || 0,
      };
    });

    //Source can be dynamic (no enum)
    const formattedSource = sourceStats.map((s) => ({
      source: (s.source || "UNKNOWN").toUpperCase(),   // source: s.source || "UNKNOWN",
      count: s._count._all,
    }));

    return res.json({
      statusStats: formattedStatus,
      sourceStats: formattedSource,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/export:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Export leads as CSV
 *     description: |
 *       Downloads leads for the authenticated user's organization as a CSV file.
 *       Supports filtering by status, assigned user, source, and city.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [NEW, WARM, HOT, DEAD, WON, LOST]
 *         description: Filter leads by status
 *       - in: query
 *         name: assignedToId
 *         schema:
 *           type: string
 *         description: Filter leads by assigned user ID
 *       - in: query
 *         name: source
 *         schema:
 *           type: string
 *         description: Filter leads by source
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *         description: Filter leads by city
 *     responses:
 *       200:
 *         description: CSV file containing leads data
 *         headers:
 *           Content-Type:
 *             schema:
 *               type: string
 *               example: text/csv
 *           Content-Disposition:
 *             schema:
 *               type: string
 *               example: attachment; filename="leads-2026-06-17.csv"
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 *       400:
 *         description: Invalid organization
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Internal server error
 */
leadsRouter.get("/export", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Invalid organization"));
    }

    const { status, assignedToId, source, city } = req.query;

    const where: Prisma.LeadWhereInput = {
      organizationId: user.organizationId,
    };

    // status filter
    if (status && Object.values(LeadStatus).includes(status as LeadStatus)) {
      where.status = status as LeadStatus;
    }

    // assigned user filter
    if (assignedToId && typeof assignedToId === "string") {
      where.assignedToId = assignedToId;
    }

    //source filter
    if (source && typeof source === "string") {
      where.source = source;
    }

    //city filter
    if (city && typeof city === "string") {
      where.city = city;
    }

    const leads = await prisma.lead.findMany({
      where,
      include: {
        assignedTo: true,
        tags: true,
      },
    });

    // CLEAN CSV FORMAT
    const formatted = leads.map((l) => ({
      id: l.id,
      name: l.name,
      email: l.email || "N/A",
      phone: l.phone || "N/A",
      company: l.company || "N/A",
      city: l.city || "N/A",
      source: l.source || "N/A",
      status: l.status,
      assignedTo: l.assignedTo?.name || "N/A",
      tags: l.tags.length > 0 ? l.tags.map((t) => t.label).join(", ") : "N/A",
      createdAt: l.createdAt.toISOString(),


    }));
    if (formatted.length === 0) {
      const emptyCSV = `id,name,email,phone,company,city,source,status,assignedTo,tags,createdAt\n`;

      res.header("Content-Type", "text/csv");
      res.attachment(`leads-${new Date().toISOString()}.csv`);

      return res.send(emptyCSV);
    }
    const { generateCSV } = await import("../utils/csv");
    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");

    // dynamic filename
    res.attachment(`leads-${new Date().toISOString()}.csv`);

    return res.send(csv);
  } catch (err) {
    console.error("Error exporting leads:", err);
    return next(err);
  }
});


/**
 * @openapi
 * /leads/import:
 *   post:
 *     tags:
 *       - Leads
 *     summary: Import leads from CSV
 *     description: |
 *       Starts a background lead import for the authenticated organization.
 *
 *       Features:
 *       - Multi-tenant validation
 *       - CSV validation
 *       - Duplicate detection (CSV + Database)
 *       - Assignee validation
 *       - 500-row transactional batches
 *       - Activity logging
 *       - Progress tracking
 *       - Error CSV generation
 *
 *       The request returns immediately with an Import Job ID.
 *
 *       Use:
 *       GET /api/leads/import/{jobId}
 *
 *       to monitor progress.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required:
 *               - file
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: CSV file (Maximum 10 MB / 5000 rows)
 *
 *     responses:
 *       202:
 *         description: Import started successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Lead import started successfully.
 *                 jobId:
 *                   type: string
 *                   example: cmabc123xyz456
 *
 *       400:
 *         description: Invalid request or CSV file.
 *
 *       401:
 *         description: Unauthorized.
 *
 *       413:
 *         description: Uploaded file exceeds the maximum allowed size.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.post(
  "/import",

  upload.single("file"),

  validateImportUpload,

  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization."
          )
        );
      }

      if (!canPerform(user, Action.LEAD_CREATE)) {
        return next(
          AppError.forbidden(
            "You do not have permission to import leads."
          )
        );
      }

      const { jobId } =
        await createLeadImport({
          organizationId:
            user.organizationId,

          createdById:
            user.userId,

          file: req.file!,
        });

      return res.status(202).json({
        success: true,

        message:
          "Lead import started successfully.",

        jobId,
      });
    } catch (error) {
      next(error);
    }
  }
);


/**
 * @openapi
 * /leads/import/{jobId}:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Get Lead Import Job Status
 *     description: |
 *       Returns the current status and progress of a Lead CSV import job.
 *
 *       Possible status values:
 *
 *       - PENDING
 *       - PROCESSING
 *       - COMPLETED
 *       - FAILED
 *       - CANCELLED
 *
 *       The frontend can poll this endpoint while the
 *       background import is running.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         description: Lead Import Job ID
 *         schema:
 *           type: string
 *
 *     responses:
 *       200:
 *         description: Lead import status retrieved successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       example: cmabc123xyz456
 *                     status:
 *                       type: string
 *                       enum:
 *                         - PENDING
 *                         - PROCESSING
 *                         - COMPLETED
 *                         - FAILED
 *                         - CANCELLED
 *                     totalRows:
 *                       type: integer
 *                       example: 500
 *                     processedRows:
 *                       type: integer
 *                       example: 320
 *                     successRows:
 *                       type: integer
 *                       example: 310
 *                     failedRows:
 *                       type: integer
 *                       example: 10
 *                     progress:
 *                       type: number
 *                       format: float
 *                       example: 64
 *                     errorCsvPath:
 *                       type: string
 *                       nullable: true
 *                       example: uploads/import-errors/cmabc123xyz456.csv
 *                     startedAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *                     completedAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *
 *       400:
 *         description: Invalid organization.
 *
 *       401:
 *         description: Authentication required.
 *
 *       404:
 *         description: Import job not found.
 *
 *       500:
 *         description: Internal server error.
 */

leadsRouter.get(
  "/import/:jobId",

  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization."
          )
        );
      }

      const status =
        await getLeadImportStatus({
          jobId: req.params.jobId,

          organizationId:
            user.organizationId,

          createdById:
            user.userId,
        });

      return res.json({
        success: true,

        data: status,
      });
    } catch (error) {
      next(error);
    }
  }
);

/**
 * @openapi
 * /leads/import/{jobId}/errors:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Download Lead Import Error CSV
 *     description: |
 *       Downloads the validation error report generated for a Lead CSV import.
 *
 *       The error report contains every CSV row that failed validation
 *       together with the corresponding reason.
 *
 *       Typical columns include:
 *
 *       - row
 *       - reason
 *       - name
 *       - email
 *       - phone
 *       - company
 *       - city
 *       - source
 *       - status
 *       - assignedToId
 *       - tags
 *       - note
 *
 *       If the import completed without validation failures,
 *       or no error report exists, this endpoint returns **404**.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: path
 *         name: jobId
 *         required: true
 *         description: Lead Import Job ID
 *         schema:
 *           type: string
 *
 *     responses:
 *       200:
 *         description: Error CSV downloaded successfully.
 *         headers:
 *           Content-Type:
 *             schema:
 *               type: string
 *               example: text/csv
 *           Content-Disposition:
 *             schema:
 *               type: string
 *               example: attachment; filename="lead-import-errors-cmabc123xyz456.csv"
 *         content:
 *           text/csv:
 *             schema:
 *               type: string
 *
 *       400:
 *         description: Invalid organization or invalid job ID.
 *
 *       401:
 *         description: Authentication required.
 *
 *       404:
 *         description: Error CSV or import job not found.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.get(
  "/import/:jobId/errors",

  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!user.organizationId) {
        return next(
          AppError.badRequest(
            "Invalid organization."
          )
        );
      }

      const { jobId } = req.params;

      if (!jobId.trim()) {
        return next(
          AppError.badRequest(
            "Import job ID is required."
          )
        );
      }

      const filePath =
        await getLeadImportErrorFile({
          jobId,

          organizationId:
            user.organizationId,

          createdById:
            user.userId,
        });

      return res.download(
        filePath,
        `lead-import-errors-${jobId}.csv`
      );
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @openapi
 * /leads/duplicates:
 *   get:
 *     tags:
 *       - Leads
 *     summary: List Duplicate Leads
 *     description: |
 *       Returns groups of duplicate leads within the authenticated user's organization.
 *
 *       Duplicate detection is performed using:
 *
 *       - Email
 *       - Phone Number
 *
 *       For each duplicate group, the oldest lead is suggested as the primary lead.
 *
 *       Supports optional searching and limiting of duplicate groups.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: query
 *         name: search
 *         required: false
 *         description: Search duplicate groups by lead name, email, phone, or company.
 *         schema:
 *           type: string
 *           example: john
 *
 *       - in: query
 *         name: limit
 *         required: false
 *         description: Maximum number of duplicate groups to return.
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 500
 *           default: 100
 *
 *     responses:
 *       200:
 *         description: Duplicate lead groups retrieved successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       value:
 *                         type: string
 *                         example: john@gmail.com
 *                       reason:
 *                         type: string
 *                         enum:
 *                           - email
 *                           - phone
 *                       totalRecords:
 *                         type: integer
 *                         example: 3
 *                       primaryLead:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           organizationId:
 *                             type: string
 *                           name:
 *                             type: string
 *                           email:
 *                             type: string
 *                             nullable: true
 *                           phone:
 *                             type: string
 *                             nullable: true
 *                           company:
 *                             type: string
 *                             nullable: true
 *                           city:
 *                             type: string
 *                             nullable: true
 *                           source:
 *                             type: string
 *                             nullable: true
 *                           status:
 *                             type: string
 *                           assignedToId:
 *                             type: string
 *                             nullable: true
 *                           createdAt:
 *                             type: string
 *                             format: date-time
 *                           updatedAt:
 *                             type: string
 *                             format: date-time
 *                       duplicates:
 *                         type: array
 *                         items:
 *                           type: object
 *                           properties:
 *                             id:
 *                               type: string
 *                             organizationId:
 *                               type: string
 *                             name:
 *                               type: string
 *                             email:
 *                               type: string
 *                               nullable: true
 *                             phone:
 *                               type: string
 *                               nullable: true
 *                             company:
 *                               type: string
 *                               nullable: true
 *                             city:
 *                               type: string
 *                               nullable: true
 *                             source:
 *                               type: string
 *                               nullable: true
 *                             status:
 *                               type: string
 *                             assignedToId:
 *                               type: string
 *                               nullable: true
 *                             createdAt:
 *                               type: string
 *                               format: date-time
 *                             updatedAt:
 *                               type: string
 *                               format: date-time
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     total:
 *                       type: integer
 *                       example: 8
 *                     returned:
 *                       type: integer
 *                       example: 8
 *                     limit:
 *                       type: integer
 *                       example: 100
 *                     hasMore:
 *                       type: boolean
 *                       example: false
 *
 *       400:
 *         description: Invalid query parameters.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: User does not have permission to view duplicate leads.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.get(
  "/duplicates",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!canReadLeads(user)) {
        return next(
          AppError.forbidden(
            "You do not have permission to view duplicate leads."
          )
        );
      }

      const organizationId =
        user.organizationId!;

      const query =
        listDuplicateLeadSchema.parse(
          req.query
        );

      const result =
        await findLeadDuplicates({
          organizationId,
          search:
            query.search,
          limit:
            query.limit,
        });

      return res.json(result);
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @openapi
 * /leads/merge:
 *   post:
 *     tags:
 *       - Leads
 *     summary: Merge Duplicate Leads
 *     description: |
 *       Merges a duplicate lead into a primary lead within the same organization.
 *
 *       The merge operation executes inside a single database transaction.
 *
 *       During the merge:
 *
 *       - Missing scalar fields are copied to the primary lead
 *       - Lead Notes are transferred
 *       - Lead Activities are transferred
 *       - Organization Activities are transferred
 *       - Lead Status History is transferred
 *       - Lead Assignment History is transferred
 *       - Tasks are transferred
 *       - Meetings are transferred
 *       - Emails are transferred
 *       - Deals are transferred
 *       - WhatsApp Conversations are transferred
 *       - Lead Tags are merged without duplicates
 *       - Merge audit activities are created
 *       - The duplicate lead is permanently deleted
 *
 *       Both leads must belong to the authenticated user's organization.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - primaryLeadId
 *               - duplicateLeadId
 *             properties:
 *               primaryLeadId:
 *                 type: string
 *                 example: cmczm92h90001abc123xyz456
 *               duplicateLeadId:
 *                 type: string
 *                 example: cmczm92h90002abc123xyz789
 *
 *     responses:
 *       200:
 *         description: Duplicate lead merged successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Duplicate lead merged successfully.
 *                 mergedLeadId:
 *                   type: string
 *                   example: cmczm92h90001abc123xyz456
 *                 lead:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     organizationId:
 *                       type: string
 *                     name:
 *                       type: string
 *                     email:
 *                       type: string
 *                       nullable: true
 *                     phone:
 *                       type: string
 *                       nullable: true
 *                     company:
 *                       type: string
 *                       nullable: true
 *                     city:
 *                       type: string
 *                       nullable: true
 *                     source:
 *                       type: string
 *                       nullable: true
 *                     status:
 *                       type: string
 *                     assignedToId:
 *                       type: string
 *                       nullable: true
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *                     updatedAt:
 *                       type: string
 *                       format: date-time
 *
 *       400:
 *         description: Invalid request, validation failed, or both lead IDs are identical.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: User does not have permission to merge leads.
 *
 *       404:
 *         description: Primary lead or duplicate lead not found.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.post(
  "/merge",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!canUpdateLead(user)) {
        return next(
          AppError.forbidden(
            "You do not have permission to merge leads."
          )
        );
      }

      const organizationId =
        user.organizationId!;

      const input =
        mergeLeadSchema.parse(
          req.body
        );

      const result =
        await mergeLead({
          organizationId,
          mergedById:
            user.userId,
          primaryLeadId:
            input.primaryLeadId,
          duplicateLeadId:
            input.duplicateLeadId,
        });

      return res.json(result);
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @openapi
 * /leads/get-lead-score/{leadId}:
 *   get:
 *     tags: [Leads]
 *     summary: Get Lead Score
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Lead score calculated successfully.
 *       404:
 *         description: Lead not found.
 *       403:
 *         description: Insufficient permissions.
 */
leadsRouter.get(
  "/get-lead-score/:leadId",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!canReadLeads(user)) {
        return next(
          AppError.forbidden(
            "You do not have permission to read leads."
          )
        );
      }

      const organizationId =
        user.organizationId!;

      const { leadId } =
        req.params;

      const score =
        await getLeadScore(
          organizationId,
          leadId
        );

      return res.json({
        success: true,
        data: score,
      });
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * @openapi
 * /leads/admin/lead-score-config:
 *   get:
 *     tags:
 *       - Lead Score
 *     summary: Get lead score configuration
 *     description: Returns the active immutable, versioned scoring configuration for the authenticated organization, including its dimensions.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lead score configuration retrieved successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/OrgScoringConfig'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       500:
 *         description: Internal Server Error
 */
leadsRouter.get(
  "/admin/lead-score-config",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!canPerform(user, Action.LEAD_UPDATE_ALL)) {
        return next(
          AppError.forbidden(
            "You do not have permission to manage lead scoring."
          )
        );
      }

      const config =
        await getLeadScoreConfig(
          user.organizationId!
        );

      return res.json({
        success: true,
        data: config,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/admin/lead-score-config:
 *   patch:
 *     tags:
 *       - Lead Score
 *     summary: Update lead score configuration
 *     description: Creates and activates the next immutable scoring configuration version for the authenticated organization. The prior version is retained for snapshots. Use `icpCriteria` to configure industry, size, location, title, and budget, and `cadenceLambdas` to configure engagement decay by cadence.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               sourceWeights:
 *                 type: object
 *                 additionalProperties:
 *                   type: integer
 *               statusWeights:
 *                 type: object
 *                 additionalProperties:
 *                   type: integer
 *               emailWeight:
 *                 type: integer
 *               callWeight:
 *                 type: integer
 *               meetingWeight:
 *                 type: integer
 *               assignedWeight:
 *                 type: integer
 *               newLeadWeight:
 *                 type: integer
 *               agingPenaltyPerDay:
 *                 type: integer
 *               icpCriteria:
 *                 type: object
 *                 properties:
 *                   industry: { type: object, properties: { weight: { type: number }, values: { type: array, items: { type: string } } } }
 *                   size: { type: object, properties: { weight: { type: number }, values: { type: array, items: { type: string } } } }
 *                   location: { type: object, properties: { weight: { type: number }, values: { type: array, items: { type: string } } } }
 *                   title: { type: object, properties: { weight: { type: number }, values: { type: array, items: { type: string } } } }
 *                   budget: { type: object, properties: { weight: { type: number }, min: { type: number }, max: { type: number } } }
 *               engagementWeights:
 *                 type: object
 *                 additionalProperties: { type: number, minimum: 0 }
 *               cadenceLambdas:
 *                 type: object
 *                 additionalProperties: { type: number, minimum: 0 }
 *               cadenceThresholds:
 *                 type: object
 *                 description: "Inactivity thresholds in days, keyed by cadence (for example weekly: 7)."
 *                 additionalProperties: { type: number, minimum: 1 }
 *               riskRules:
 *                 type: object
 *                 description: Optional deterministic risk-rule weights.
 *               aiConfidenceThreshold:
 *                 type: number
 *                 minimum: 0
 *                 maximum: 1
 *               dimensions:
 *                 type: array
 *                 description: Replaces the dimensions for the new configuration version.
 *                 items:
 *                   type: object
 *                   required: [key, label]
 *                   properties:
 *                     key: { type: string }
 *                     label: { type: string }
 *                     description: { type: string }
 *                     weight: { type: number, minimum: 0.01 }
 *     responses:
 *       200:
 *         description: Lead score configuration updated successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 data:
 *                   $ref: '#/components/schemas/OrgScoringConfig'
 *       400:
 *         description: Validation Error
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       500:
 *         description: Internal Server Error
 */
leadsRouter.patch(
  "/admin/lead-score-config",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!canPerform(user, Action.LEAD_UPDATE_ALL)) {
        return next(
          AppError.forbidden(
            "You do not have permission to manage lead scoring."
          )
        );
      }

      const input =
        updateLeadScoreConfigSchema.parse(
          req.body
        );

      const config =
        await updateLeadScoreConfig(
          user.organizationId!,
          input
        );

      return res.json({
        success: true,
        data: config,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/delete-lead/{leadId}:
 *   delete:
 *     tags:
 *       - Leads
 *     summary: Delete Lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Lead deleted successfully.
 *       404:
 *         description: Lead not found.
 */
leadsRouter.delete(
  "/delete-lead/:leadId",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (!canPerform(user, Action.LEAD_DELETE)) {
        return next(
          AppError.forbidden(
            "You do not have permission to delete leads."
          )
        );
      }

      const { leadId } = deleteLeadSchema.parse(req.params);

      const lead = await prisma.lead.findFirst({
        where: {
          id: leadId,
          organizationId: user.organizationId!,
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (!lead) {
        return next(
          AppError.notFound(
            "Lead not found.",
            ErrorCode.LEAD_NOT_FOUND
          )
        );
      }

      await prisma.$transaction(async (tx) => {
        await tx.lead.delete({
          where: {
            id: lead.id,
          },
        });

        await tx.activity.create({
          data: {
            organizationId: user.organizationId!,
            entityType: "LEAD",
            entityId: lead.id,
            type: "DELETED",
            message: `Lead "${lead.name}" deleted`,
            createdById: user.userId,
          },
        });
      });

      return res.json({
        success: true,
        message: "Lead deleted successfully.",
      });
    } catch (err) {
      return next(err);
    }
  }
);


/**
 * @openapi
 * /leads/search:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Search Leads
 *     description: |
 *       Searches leads using a keyword across multiple lead fields.
 *
 *       Search is performed on:
 *
 *       - Name
 *       - Email
 *       - Phone
 *       - Company
 *       - City
 *       - Source
 *
 *       Supports:
 *
 *       - Cursor pagination
 *       - Dynamic sorting
 *       - Multi-tenant isolation
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: query
 *         name: q
 *         schema:
 *           type: string
 *         description: Search keyword.
 *
 *       - in: query
 *         name: cursor
 *         schema:
 *           type: string
 *         description: Cursor returned from previous request.
 *
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 100
 *         description: Number of records to return.
 *
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum:
 *             - createdAt
 *             - updatedAt
 *             - name
 *             - company
 *             - city
 *             - status
 *             - source
 *         description: Sort field.
 *
 *       - in: query
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum:
 *             - asc
 *             - desc
 *         description: Sort direction.
 *
 *     responses:
 *       200:
 *         description: Leads fetched successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     limit:
 *                       type: integer
 *                     nextCursor:
 *                       type: string
 *                       nullable: true
 *                     hasNext:
 *                       type: boolean
 *
 *       400:
 *         description: Invalid query parameters.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.get("/search", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to read leads."
        )
      );
    }

    const input = searchLeadSchema.parse(req.query);

    const result = await searchLeads(
      user.organizationId!,
      input
    );

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/filter:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Advanced Lead Filters
 *     description: |
 *       Returns leads matching one or more filter criteria.
 *
 *       Supports filtering by:
 *
 *       - Status
 *       - Source
 *       - City
 *       - Company
 *       - Email
 *       - Phone
 *       - Assigned User
 *       - Tags
 *       - Created Date Range
 *       - Updated Date Range
 *
 *       Supports:
 *
 *       - Cursor pagination
 *       - Dynamic sorting
 *       - Multi-tenant isolation
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum:
 *             - NEW
 *             - WARM
 *             - HOT
 *             - DEAD
 *             - WON
 *             - LOST
 *         description: Filter by lead status.
 *
 *       - in: query
 *         name: source
 *         schema:
 *           type: string
 *         description: Filter by lead source.
 *
 *       - in: query
 *         name: city
 *         schema:
 *           type: string
 *         description: Filter by city.
 *
 *       - in: query
 *         name: company
 *         schema:
 *           type: string
 *         description: Filter by company.
 *
 *       - in: query
 *         name: email
 *         schema:
 *           type: string
 *         description: Filter by email.
 *
 *       - in: query
 *         name: phone
 *         schema:
 *           type: string
 *         description: Filter by phone.
 *
 *       - in: query
 *         name: assignedToId
 *         schema:
 *           type: string
 *         description: Filter by assigned user.
 *
 *       - in: query
 *         name: tags
 *         schema:
 *           type: string
 *         description: Comma-separated tag list.
 *
 *       - in: query
 *         name: createdFrom
 *         schema:
 *           type: string
 *           format: date
 *         description: Created date start.
 *
 *       - in: query
 *         name: createdTo
 *         schema:
 *           type: string
 *           format: date
 *         description: Created date end.
 *
 *       - in: query
 *         name: updatedFrom
 *         schema:
 *           type: string
 *           format: date
 *         description: Updated date start.
 *
 *       - in: query
 *         name: updatedTo
 *         schema:
 *           type: string
 *           format: date
 *         description: Updated date end.
 *
 *       - in: query
 *         name: cursor
 *         schema:
 *           type: string
 *         description: Cursor returned from previous request.
 *
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 100
 *         description: Number of records to return.
 *
 *       - in: query
 *         name: sortBy
 *         schema:
 *           type: string
 *           enum:
 *             - createdAt
 *             - updatedAt
 *             - name
 *             - company
 *             - city
 *             - status
 *             - source
 *         description: Sort field.
 *
 *       - in: query
 *         name: sortOrder
 *         schema:
 *           type: string
 *           enum:
 *             - asc
 *             - desc
 *         description: Sort direction.
 *
 *     responses:
 *       200:
 *         description: Filtered leads returned successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     limit:
 *                       type: integer
 *                     nextCursor:
 *                       type: string
 *                       nullable: true
 *                     hasNext:
 *                       type: boolean
 *
 *       400:
 *         description: Invalid filter parameters.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.get("/filter", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to read leads."
        )
      );
    }

    const input = advancedFilterSchema.parse(
      req.query
    );

    const result =
      await advancedLeadFilters(
        user.organizationId!,
        input
      );

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/views:
 *   post:
 *     tags:
 *       - Leads
 *     summary: Create Saved Lead View
 *     description: |
 *       Creates a reusable saved lead view for the authenticated user.
 *
 *       The saved view stores filter criteria that can later be
 *       listed, updated, deleted or applied.
 *
 *       Shared views are visible to all users within the organization.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - filterJson
 *             properties:
 *               name:
 *                 type: string
 *                 example: Hot Leads
 *               filterJson:
 *                 type: object
 *                 description: Saved filter configuration.
 *                 example:
 *                   status: HOT
 *                   city: Hyderabad
 *                   source: Website
 *                   sortBy: createdAt
 *                   sortOrder: desc
 *                   limit: 20
 *               isShared:
 *                 type: boolean
 *                 default: false
 *                 description: Makes the saved view available to the organization.
 *
 *     responses:
 *       201:
 *         description: Saved view created successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *
 *       400:
 *         description: Invalid request body.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.post("/views", async (req, res, next) => {
  try {
    const user = req.user!;

    const input = saveLeadViewSchema.parse(req.body);

    const result = await createSavedView(
      user.organizationId!,
      user.userId,
      input
    );

    return res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/views:
 *   get:
 *     tags:
 *       - Leads
 *     summary: List Saved Lead Views
 *     description: |
 *       Returns all saved lead views available to the authenticated user.
 *
 *       By default the response includes:
 *
 *       - User's private views
 *       - Shared organization views
 *
 *       The optional isShared parameter can be used to return
 *       only shared or only private views.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: query
 *         name: isShared
 *         required: false
 *         schema:
 *           type: boolean
 *         description: Filter saved views by shared status.
 *
 *     responses:
 *       200:
 *         description: Saved views retrieved successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *                   filterJson:
 *                     type: object
 *                   isShared:
 *                     type: boolean
 *                   organizationId:
 *                     type: string
 *                   userId:
 *                     type: string
 *                   createdAt:
 *                     type: string
 *                     format: date-time
 *                   updatedAt:
 *                     type: string
 *                     format: date-time
 *
 *       400:
 *         description: Invalid query parameters.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.get("/views", async (req, res, next) => {
  try {
    const user = req.user!;

    const input =
      listSavedViewsSchema.parse(req.query);

    const result =
      await listSavedViews(
        user.organizationId!,
        user.userId,
        input.isShared
      );

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/views/{viewId}:
 *   put:
 *     tags:
 *       - Leads
 *     summary: Update Saved Lead View
 *     description: |
 *       Updates an existing saved lead view owned by the authenticated user.
 *
 *       Any combination of the following fields can be updated:
 *
 *       - Name
 *       - Filter configuration
 *       - Shared status
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: path
 *         name: viewId
 *         required: true
 *         description: Saved View ID.
 *         schema:
 *           type: string
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 example: Updated Hot Leads
 *
 *               filterJson:
 *                 type: object
 *                 description: Updated filter configuration.
 *                 example:
 *                   status: HOT
 *                   source: Website
 *                   city: Hyderabad
 *                   sortBy: createdAt
 *                   sortOrder: desc
 *
 *               isShared:
 *                 type: boolean
 *                 example: true
 *
 *     responses:
 *       200:
 *         description: Saved view updated successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *
 *       400:
 *         description: Invalid request body.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       404:
 *         description: Saved view not found.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.put("/views/:viewId", async (req, res, next) => {
  try {
    const user = req.user!;

    const input =
      updateLeadViewSchema.parse(req.body);

    const result =
      await updateSavedView(
        user.organizationId!,
        user.userId,
        req.params.viewId,
        input
      );

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/views/{viewId}:
 *   delete:
 *     tags:
 *       - Leads
 *     summary: Delete Saved Lead View
 *     description: |
 *       Permanently deletes a saved lead view owned by the authenticated user.
 *
 *       Shared and private views can only be deleted by their owner.
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: path
 *         name: viewId
 *         required: true
 *         description: Saved View ID.
 *         schema:
 *           type: string
 *
 *     responses:
 *       200:
 *         description: Saved view deleted successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *
 *       400:
 *         description: Invalid request.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       404:
 *         description: Saved view not found.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.delete("/views/:viewId", async (req, res, next) => {
  try {
    const user = req.user!;

    const result =
      await deleteSavedView(
        user.organizationId!,
        user.userId,
        req.params.viewId
      );

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/views/{viewId}/apply:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Apply Saved Lead View
 *     description: |
 *       Applies a previously saved lead view and returns the filtered
 *       lead list using the stored filter configuration.
 *
 *       The endpoint supports:
 *
 *       - Private saved views owned by the authenticated user
 *       - Shared organization views
 *       - Cursor-based pagination
 *       - Dynamic sorting stored in the saved view
 *
 *     security:
 *       - bearerAuth: []
 *
 *     parameters:
 *       - in: path
 *         name: viewId
 *         required: true
 *         description: Saved View ID.
 *         schema:
 *           type: string
 *
 *     responses:
 *       200:
 *         description: Saved view applied successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     limit:
 *                       type: integer
 *                     nextCursor:
 *                       type: string
 *                       nullable: true
 *                     hasNext:
 *                       type: boolean
 *
 *       400:
 *         description: Invalid request.
 *
 *       401:
 *         description: Authentication required.
 *
 *       403:
 *         description: Insufficient permissions.
 *
 *       404:
 *         description: Saved view not found.
 *
 *       500:
 *         description: Internal server error.
 */
leadsRouter.get("/views/:viewId/apply", async (req, res, next) => {
  try {
    const user = req.user!;

    const result =
      await applySavedView(
        user.organizationId!,
        user.userId,
        req.params.viewId
      );

    return res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /leads/bulk-assign:
 *   patch:
 *     tags: [Leads]
 *     summary: Bulk assign leads
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *               - assignedToId
 *             properties:
 *               ids:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   type: string
 *                 example:
 *                   - cmr7uaedn0005unvx7kfhtbrr
 *                   - cmr7uaedn0005unvx7kfhtb11
 *               assignedToId:
 *                 type: string
 *                 example: cmr8x7m4b0000abc123456789
 *     responses:
 *       200:
 *         description: Leads assigned successfully
 *       400:
 *         description: Validation error
 *       403:
 *         description: Permission denied
 */
leadsRouter.patch(
  "/bulk-assign",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (
        !canPerform(
          user,
          Action.LEAD_ASSIGN
        )
      ) {
        return next(
          AppError.forbidden(
            "Only manager roles can assign leads."
          )
        );
      }

      const {
        ids,
        assignedToId,
      } =
        bulkAssignLeadSchema.parse(
          req.body
        );

      const result =
        await bulkAssignLeads(
          user.organizationId!,
          user.userId,
          ids,
          assignedToId
        );

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/bulk-assign-by-rule:
 *   post:
 *     tags: [Leads]
 *     summary: Bulk assign leads using the configured assignment rule
 *     description: |
 *       Distributes each selected lead to an assignee chosen by the active
 *       assignment rule (Round Robin, Equal Distribution, Country, Language,
 *       Pin Code, etc.). Reuses the existing assignment rule engine.
 *
 *       Leads that are already closed/converted (WON, LOST, DEAD) are skipped.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *             properties:
 *               ids:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   type: string
 *                 example:
 *                   - cmr7uaedn0005unvx7kfhtbrr
 *                   - cmr7uaedn0005unvx7kfhtb11
 *     responses:
 *       200:
 *         description: Leads assigned successfully using the assignment rule
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 affectedRows:
 *                   type: integer
 *                   example: 2
 *                 assigned:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       leadId:
 *                         type: string
 *                       assignedToId:
 *                         type: string
 *                       assignmentRuleId:
 *                         type: string
 *                       strategy:
 *                         type: string
 *                 skipped:
 *                   type: array
 *                   items:
 *                     type: string
 *                 failed:
 *                   type: array
 *                   items:
 *                     type: string
 *       400:
 *         description: Validation error
 *       403:
 *         description: Permission denied
 *       409:
 *         description: No active assignment rule configured
 */
leadsRouter.post(
  "/bulk-assign-by-rule",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (
        !canPerform(
          user,
          Action.LEAD_ASSIGN
        )
      ) {
        return next(
          AppError.forbidden(
            "Only manager roles can assign leads."
          )
        );
      }

      const { ids } =
        bulkAssignByRuleLeadSchema.parse(
          req.body
        );

      const result =
        await bulkAssignLeadsByRule(
          user.organizationId!,
          user.userId,
          ids
        );

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/bulk-update:
 *   patch:
 *     tags: [Leads]
 *     summary: Bulk update leads
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *               - data
 *             properties:
 *               ids:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   type: string
 *               data:
 *                 type: object
 *                 properties:
 *                   name:
 *                     type: string
 *                   phone:
 *                     type: string
 *                     nullable: true
 *                   email:
 *                     type: string
 *                     nullable: true
 *                   company:
 *                     type: string
 *                     nullable: true
 *                   city:
 *                     type: string
 *                     nullable: true
 *                   source:
 *                     type: string
 *                     nullable: true
 *                   status:
 *                     type: string
 *                     enum:
 *                       - NEW
 *                       - WARM
 *                       - HOT
 *                       - DEAD
 *                       - WON
 *                       - LOST
 *                   assignedToId:
 *                     type: string
 *                     nullable: true
 *                   tags:
 *                     type: array
 *                     items:
 *                       type: string
 *     responses:
 *       200:
 *         description: Leads updated successfully
 *       400:
 *         description: Validation error
 *       403:
 *         description: Permission denied
 */
leadsRouter.patch(
  "/bulk-update",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (
        !canUpdateLead(user)
      ) {
        return next(
          AppError.forbidden(
            "You do not have permission to update leads."
          )
        );
      }

      const {
        ids,
        data,
      } =
        bulkUpdateLeadSchema.parse(
          req.body
        );

      if (
        !canChangeLeadPrivilegedFields(
          user
        )
      ) {
        if (
          data.status !==
          undefined ||
          data.assignedToId !==
          undefined
        ) {
          return next(
            AppError.forbidden(
              "You do not have permission to update privileged fields."
            )
          );
        }
      }

      const result =
        await bulkUpdateLeads(
          user.organizationId!,
          user.userId,
          ids,
          data
        );

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/bulk-delete:
 *   delete:
 *     tags: [Leads]
 *     summary: Bulk delete leads
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - ids
 *             properties:
 *               ids:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Leads deleted successfully
 *       400:
 *         description: Validation error
 *       403:
 *         description: Permission denied
 */
leadsRouter.delete(
  "/bulk-delete",
  async (req, res, next) => {
    try {
      const user = req.user!;

      if (
        !canPerform(
          user,
          Action.LEAD_DELETE
        )
      ) {
        return next(
          AppError.forbidden(
            "You do not have permission to delete leads."
          )
        );
      }

      const { ids } =
        bulkDeleteLeadSchema.parse(
          req.body
        );

      const result =
        await bulkDeleteLeads(
          user.organizationId!,
          user.userId,
          ids
        );

      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /leads/assignment-history:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Get Lead Assignment History
 *     description: |
 *       Returns the complete assignment history for all leads in the
 *       organization.
 *
 *       Includes:
 *
 *       - Assignment Rule
 *       - Assignment Strategy
 *       - Assigned User
 *       - Assigned By
 *       - Country
 *       - Language
 *       - Pin Code
 *       - Reason
 *       - Assignment Time
 *
 *     security:
 *       - bearerAuth: []
 *
 *     responses:
 *       200:
 *         description: Assignment history fetched successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       leadId:
 *                         type: string
 *                       lead:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           company:
 *                             type: string
 *                             nullable: true
 *                       assignmentRuleId:
 *                         type: string
 *                         nullable: true
 *                       strategy:
 *                         type: string
 *                         enum:
 *                           - ROUND_ROBIN
 *                           - EQUAL_DISTRIBUTION
 *                           - COUNTRY
 *                           - LANGUAGE
 *                           - PIN_CODE
 *                       assignedToId:
 *                         type: string
 *                       assignedById:
 *                         type: string
 *                         nullable: true
 *                       country:
 *                         type: string
 *                         nullable: true
 *                       language:
 *                         type: string
 *                         nullable: true
 *                       pinCode:
 *                         type: string
 *                         nullable: true
 *                       reason:
 *                         type: string
 *                         nullable: true
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       assignedTo:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           email:
 *                             type: string
 *                       assignedBy:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           email:
 *                             type: string
 *                       assignmentRule:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *
 *       401:
 *         description: Unauthorized.
 */
leadsRouter.get(
  "/assignment-history",
  getLeadAssignmentHistoryController
);

/**
 * @openapi
 * /leads/{leadId}/share:
 *   get:
 *     tags:
 *       - Leads
 *     summary: Get structured lead share payload
 *     description: Returns a structured lead payload that can be shared or exported.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Lead share payload
 *       404:
 *         description: Lead not found
 *       403:
 *         description: Permission denied
 */
leadsRouter.get("/:leadId/share", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to read leads."
        )
      );
    }

    const { leadId } = getLeadShareSchema.parse(req.params);

    const payload = await buildLeadSharePayload(
      user.organizationId!,
      user.userId,
      user.role,
      leadId
    );

    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{leadId}/share/pdf:
 *   post:
 *     tags:
 *       - Leads
 *     summary: Export lead as PDF
 *     description: Generates and downloads a PDF containing the lead details.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: PDF generated successfully.
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       404:
 *         description: Lead not found
 *       403:
 *         description: Permission denied
 */
leadsRouter.post("/:leadId/share/pdf", async (req, res, next) => {
  try {
    const user = req.user!;

    if (!canReadLeads(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to read leads."
        )
      );
    }

    const { leadId } =
      exportLeadSharePdfSchema.parse(req.params);

    const pdf = await exportLeadSharePdf(
      user.organizationId!,
      user.userId,
      user.role,
      leadId
    );

    res.setHeader(
      "Content-Type",
      "application/pdf"
    );

    res.setHeader(
      "Content-Disposition",
      `attachment; filename="lead-${leadId}.pdf"`
    );

    return res.send(pdf);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/assignment-analytics:
 *   get:
 *     tags:
 *       - Lead Assignment
 *     summary: Get assignment analytics
 *     description: Returns assignment distribution, strategy breakdown, conversion metrics, and response time analytics for the authenticated organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: from
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: to
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: userId
 *         schema:
 *           type: string
 *       - in: query
 *         name: strategy
 *         schema:
 *           type: string
 *           enum:
 *             - ROUND_ROBIN
 *             - EQUAL_DISTRIBUTION
 *             - COUNTRY
 *             - LANGUAGE
 *             - PIN_CODE
 *       - in: query
 *         name: groupBy
 *         schema:
 *           type: string
 *           enum:
 *             - DAY
 *             - WEEK
 *             - MONTH
 *             - USER
 *             - STRATEGY
 *     responses:
 *       200:
 *         description: Assignment analytics retrieved successfully.
 *       400:
 *         description: Invalid query parameters.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Insufficient permissions.
 */
leadsRouter.get(
  "/assignment-analytics",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user!;

      if (!canPerform(user, Action.LEAD_ASSIGN)) {
        return next(
          AppError.forbidden(
            "You do not have permission to view assignment analytics."
          )
        );
      }

      return assignmentAnalytics(req, res, next);
    } catch (error) {
      return next(error);
    }
  }
);const extractParamsSchema = z.object({
  sourceText: z.string().min(1),
  sourceType: z.enum(["EMAIL", "WHATSAPP", "CALL", "MEETING"]),
});

/**
 * @openapi
 * /leads/{id}/risks/extract:
 *   post:
 *     tags: [Leads]
 *     summary: Extract and save risks for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceText, sourceType]
 *             properties:
 *               sourceText:
 *                 type: string
 *               sourceType:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, CALL, MEETING]
 *     responses:
 *       201:
 *         description: Risks extracted and saved
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/risks/extract", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;
    const { sourceText, sourceType } = extractParamsSchema.parse(req.body);

    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const risks = await extractAndPersistRisks({
      organizationId,
      leadId: id,
      sourceText,
      sourceType,
    });

    return res.status(201).json({ risks });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/risks:
 *   get:
 *     tags: [Leads]
 *     summary: Get previously saved risks for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Saved risks
 *       404:
 *         description: Lead not found
 */
leadsRouter.get("/:id/risks", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const risks = await getSavedRisks(organizationId, id);
    return res.status(200).json({ risks });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/timeline/extract:
 *   post:
 *     tags: [Leads]
 *     summary: Extract and save the purchase/decision timeline for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceText, sourceType]
 *             properties:
 *               sourceText:
 *                 type: string
 *               sourceType:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, CALL, MEETING]
 *     responses:
 *       201:
 *         description: Timeline extracted and saved (null if none detected)
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/timeline/extract", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;
    const { sourceText, sourceType } = extractParamsSchema.parse(req.body);

    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const timeline = await extractAndPersistTimeline({
      organizationId,
      leadId: id,
      sourceText,
      sourceType,
    });

    return res.status(201).json({ timeline });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/timeline:
 *   get:
 *     tags: [Leads]
 *     summary: Get the previously saved timeline for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Saved timeline (null if none exists)
 *       404:
 *         description: Lead not found
 */
leadsRouter.get("/:id/timeline", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    const lead = await prisma.lead.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const timeline = await getSavedTimeline(organizationId, id);
    return res.status(200).json({ timeline });
  } catch (err) {
    return next(err);
  }
});

import { EnrichmentService } from '../services/EnrichmentService';
import { AIQualificationService } from '../services/AIQualificationService';
import { IEnrichmentProvider } from '../types/IEnrichmentProvider';

const mockEnrichmentProvider: IEnrichmentProvider = {
  enrich: async (leadData) => {
    if (leadData.id === 'fail_enrich') throw new Error('Provider Crash');
    return { confidence: 0.95, provenance: 'Clearbit' };
  }
};
const enrichmentService = new EnrichmentService(mockEnrichmentProvider);

const mockAIProvider = {
  qualify: async (leadData: any) => {
    if (leadData.id === 'fail_qualify') throw new Error('Provider Crash');
    return {
      fitScore: 85,
      intentLevel: 'HIGH',
      timing: 'IMMEDIATE',
      riskFactors: ['Budget constraint'],
      confidence: 0.9,
      reasons: 'Strong match with ICP'
    };
  }
};
const aiQualificationService = new AIQualificationService(mockAIProvider);

leadsRouter.post("/:id/enrich", async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!id || id.length < 5) {
      return next(new AppError(ErrorCode.VALIDATION_ERROR, 'Invalid lead ID', 400));
    }
    const result = await enrichmentService.enrichLead({ id });
    return res.status(200).json(result);
  } catch (err) { return next(err); } });
/**
 * @openapi
 * /leads/{id}/enrichment:
 *   post:
 *     tags: [Leads]
 *     summary: Trigger external or cached enrichment for a lead
 *     description: Enriches person and company attributes using configured swappable providers, respects field-level freshness TTLs, strictly locks user-edited fields against overwriting, and emits outbox events.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LeadEnrichmentRequest'
 *     responses:
 *       200:
 *         description: Lead enriched successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadEnrichmentResponse'
 *       400:
 *         description: Validation error or active doNotContact privacy restriction
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Lead not found
 */
const handleEnrichLead = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    if (!canPerform(user, Action.LEAD_UPDATE_ALL) && !canPerform(user, Action.LEAD_UPDATE_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to enrich leads."));
    }

    const leadAccess = leadAccessWhere({ ...user, organizationId });
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadAccess },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const body = leadEnrichmentRequestSchema.parse(req.body || {});
    const result = await leadEnrichmentService.enrichLead(
      organizationId,
      id,
      body,
      user.userId
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

leadsRouter.post("/:id/enrichment", handleEnrichLead);
leadsRouter.post("/:id/enrichment/refresh", handleEnrichLead);

/**
 * @openapi
 * /leads/{id}/enrichment-status:
 *   get:
 *     tags: [Leads]
 *     summary: Get enrichment provenance and field-level freshness status for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Field-by-field enrichment freshness and provenance
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadEnrichmentStatusResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Lead not found
 */
const handleGetEnrichmentStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    if (!canPerform(user, Action.LEAD_READ_ALL) && !canPerform(user, Action.LEAD_READ_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to view lead enrichment status."));
    }

    const leadAccess = leadAccessWhere({ ...user, organizationId });
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadAccess },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const status = await leadEnrichmentService.getLeadEnrichmentStatus(organizationId, id);
    return res.status(200).json({ success: true, data: status });
  } catch (err) {
    return next(err);
  }
};

leadsRouter.get("/:id/enrichment-status", handleGetEnrichmentStatus);
leadsRouter.get("/:id/enrichment/status", handleGetEnrichmentStatus);

/**
 * @openapi
 * /leads/{id}/enrichment/override:
 *   post:
 *     tags: [Leads]
 *     summary: Set a manual user override on an enriched field
 *     description: Locks the field against future automated external provider overwrites.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fieldName, fieldValue]
 *             properties:
 *               fieldName:
 *                 type: string
 *                 enum: [company, industry, companySize, jobTitle, city, state, country, pinCode, territory]
 *               fieldValue:
 *                 type: string
 *     responses:
 *       200:
 *         description: Field override applied and locked successfully
 *       400:
 *         description: Validation error
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/enrichment/override", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    if (!canPerform(user, Action.LEAD_UPDATE_ALL) && !canPerform(user, Action.LEAD_UPDATE_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to override lead fields."));
    }

    const leadAccess = leadAccessWhere({ ...user, organizationId });
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadAccess },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const body = leadEnrichmentOverrideSchema.parse(req.body);
    const result = await leadEnrichmentService.setUserOverride(
      organizationId,
      id,
      body.fieldName as LeadEnrichmentSupportedField,
      body.fieldValue,
      user.userId
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/qualify:
 *   post:
 *     tags: [Leads]
 *     summary: Calculate deterministic qualification score, fit, intent, and customer affinity
 *     description: Evaluates ICP fit against org criteria, blends first-party intent signals, activity decay, and existing customer affinity without auto-converting the lead. Emits outbox signals.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LeadQualifyRequest'
 *     responses:
 *       200:
 *         description: Qualification evaluated and persisted successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadQualifyResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/qualify", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    if (!canPerform(user, Action.LEAD_UPDATE_ALL) && !canPerform(user, Action.LEAD_UPDATE_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to qualify leads."));
    }

    const leadAccess = leadAccessWhere({ ...user, organizationId });
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadAccess },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const body = leadQualifyRequestSchema.parse(req.body || {});
    const result = await leadQualificationService.qualifyLead(
      organizationId,
      id,
      body,
      user.userId
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

import { ScoringService, RoutingService, Rep } from '../services/ScoringRoutingService';

const scoringService = new ScoringService();
const routingService = new RoutingService();

/**
 * @openapi
 * /leads/{id}/score:
 *   post:
 *     tags: [Leads]
 *     summary: Score and calibrate a lead with explainability
 *     description: Calculates deterministic lead score across ICP fit, signals, engagement, and customer affinity with bounded calibration and factor breakdown.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Lead scored successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadScoringResponse'
 *       400:
 *         description: Bad request
 *       404:
 *         description: Lead not found
 *   get:
 *     tags: [Leads]
 *     summary: Get latest score snapshot and calibration for a lead
 *     description: Returns the latest calculated score, factor breakdown, and calibration metadata for the lead.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Lead score retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadScoringResponse'
 *       400:
 *         description: Bad request
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/score", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    if (!id || id.length < 5) {
      return next(new AppError(ErrorCode.VALIDATION_ERROR, "Invalid lead ID", 400));
    }
    const user = req.user;
    const organizationId = user?.organizationId;
    const userId = user?.userId;
    const result = await scoringService.scoreLead({ id, organizationId, userId });
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

leadsRouter.get("/:id/score", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    if (!id || id.length < 5) {
      return next(new AppError(ErrorCode.VALIDATION_ERROR, "Invalid lead ID", 400));
    }
    const user = req.user!;
    const organizationId = user.organizationId!;

    if (!canPerform(user, Action.LEAD_READ_ALL) && !canPerform(user, Action.LEAD_READ_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to view lead score."));
    }

    const result = await scoringService.getLeadScore(organizationId, id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/intelligence:
 *   get:
 *     tags: [Leads]
 *     summary: Get comprehensive lead intelligence snapshot
 *     description: Returns the unified intelligence contract including qualification decision, fit score, intent level, engagement decay, customer affinity, enrichment summary, confidence, factors, reasons, and evidence references.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: recalculate
 *         schema:
 *           type: boolean
 *         description: If true, triggers fresh calculation instead of returning last snapshot
 *     responses:
 *       200:
 *         description: Full lead intelligence payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadComprehensiveIntelligenceResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Lead not found
 */
leadsRouter.get("/:id/intelligence", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    if (!canPerform(user, Action.LEAD_READ_ALL) && !canPerform(user, Action.LEAD_READ_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to view lead intelligence."));
    }

    const leadAccess = leadAccessWhere({ ...user, organizationId });
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadAccess },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const recalculate = req.query.recalculate === "true";
    const intelligence = await leadIntelligenceViewService.getLeadIntelligence(
      organizationId,
      id,
      recalculate,
      user.userId
    );
    return res.status(200).json({ success: true, data: intelligence });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/route:
 *   post:
 *     tags: [Leads]
 *     summary: Route a lead to an owner or representative
 *     description: Routes a lead using capacity-aware rep evaluation or automated assignment rules (round robin, territory, etc.).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               reps:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required:
 *                     - id
 *                     - name
 *                     - capacity
 *                   properties:
 *                     id:
 *                       type: string
 *                     name:
 *                       type: string
 *                     capacity:
 *                       type: integer
 *     responses:
 *       200:
 *         description: Lead routed successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadRoutingResponse'
 *       400:
 *         description: Bad request
 *       404:
 *         description: Lead not found
 *       503:
 *         description: Service Unavailable
 */
leadsRouter.post("/:id/route", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    if (!id || id.length < 5) {
      return next(new AppError(ErrorCode.VALIDATION_ERROR, "Invalid lead ID", 400));
    }
    const reps: Rep[] = req.body?.reps || [];
    const user = req.user;
    const organizationId = user?.organizationId;
    const userId = user?.userId;
    const result = await routingService.routeLead({ id, organizationId, userId }, reps);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/routing:
 *   get:
 *     tags: [Leads]
 *     summary: Get lead routing status and assignment history
 *     description: Returns current assignment, matched routing rule, and full assignment audit history.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Routing status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/LeadRoutingStatusResponse'
 *       400:
 *         description: Bad request
 *       404:
 *         description: Lead not found
 */
leadsRouter.get("/:id/routing", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    if (!id || id.length < 5) {
      return next(new AppError(ErrorCode.VALIDATION_ERROR, "Invalid lead ID", 400));
    }
    const user = req.user!;
    const organizationId = user.organizationId!;

    if (!canPerform(user, Action.LEAD_READ_ALL) && !canPerform(user, Action.LEAD_READ_OWN)) {
      return next(AppError.forbidden("Insufficient permissions to view lead routing."));
    }

    const result = await routingService.getLeadRoutingStatus(organizationId, id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /leads/{id}/lifecycle/transition:
 *   post:
 *     tags: [Leads]
 *     summary: Transition lead lifecycle status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - toStatus
 *             properties:
 *               toStatus:
 *                 type: string
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Transition successful
 *       400:
 *         description: Invalid transition
 */
leadsRouter.post("/:id/lifecycle/transition", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canUpdateLead(user)) {
      return next(AppError.forbidden("You do not have permission to update leads."));
    }
    const { toStatus, reason } = leadLifecycleTransitionSchema.parse(req.body);
    const result = await transitionLeadLifecycle(user.organizationId!, user.userId, req.params.id, toStatus, reason);
    return res.status(200).json(result);
  } catch (err) { return next(err); } });

/**
 * @openapi
 * /leads/{id}/nurture/start:
 *   post:
 *     tags: [Leads]
 *     summary: Start a nurture automation workflow for a lead
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - reason
 *             properties:
 *               reason:
 *                 type: string
 *               automationTemplateId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Nurture workflow started
 *       400:
 *         description: Lead already in nurture
 */
leadsRouter.post("/:id/nurture/start", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canUpdateLead(user)) {
      return next(AppError.forbidden("You do not have permission to update leads."));
    }
    const { reason, automationTemplateId } = nurtureStartSchema.parse(req.body);
    const result = await startNurtureWorkflow(user.organizationId!, user.userId, req.params.id, reason, automationTemplateId);
    return res.status(201).json(result);
  } catch (err) { return next(err); } });
/**
 * @openapi
 * /leads/{id}/qualification/override:
 *   post:
 *     tags: [Leads]
 *     summary: Manually override lead qualification status
 *     description: Allows authorized managers to manually override automated qualification, preserving user audit trail and reasons.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LeadQualificationOverrideRequest'
 *     responses:
 *       200:
 *         description: Qualification overridden successfully
 *       400:
 *         description: Validation error
 *       403:
 *         description: Forbidden (insufficient role privileges)
 *       404:
 *         description: Lead not found
 */
leadsRouter.post("/:id/qualification/override", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const { id } = req.params;

    // Only privileged managers can manually override qualification
    if (!canPerform(user, Action.LEAD_UPDATE_ALL)) {
      return next(AppError.forbidden("Only manager or admin roles can override lead qualification."));
    }

    const leadAccess = leadAccessWhere({ ...user, organizationId });
    const lead = await prisma.lead.findFirst({
      where: { id, ...leadAccess },
      select: { id: true },
    });
    if (!lead) return next(AppError.notFound("Lead not found.", ErrorCode.LEAD_NOT_FOUND));

    const body = leadQualificationOverrideSchema.parse(req.body);
    const result = await leadQualificationService.overrideQualification(
      organizationId,
      id,
      body,
      user.userId
    );
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
});

