import { Router, Request, Response, NextFunction } from "express";
import { requireAuth } from "../middleware/auth";
import { AppError } from "../shared/error";
import {
  ActivityIngestPayloadSchema,
  ActivityTimelineFilterSchema,
  MeetingPrepRequestSchema,
  MeetingExtractionRequestSchema,
  CreateSequenceSchema,
  EnrollSequenceSchema,
  CreatePlaybookSchema,
  CreateQuoteSchema,
  ESignWebhookPayloadSchema,
} from "../services/salesExecution/contracts/types";
import { activityProcessingService } from "../services/salesExecution/activityProcessing.service";
import { meetingIntelligenceService } from "../services/salesExecution/meetingIntelligence.service";
import { sequenceEngineService } from "../services/salesExecution/sequenceEngine.service";
import { playbookEngineService } from "../services/salesExecution/playbookEngine.service";
import { quoteService } from "../services/salesExecution/quoteService.service";
import { esignWebhookService } from "../services/salesExecution/esignWebhook.service";

export const salesExecutionRouter = Router();

// ─────────────────────────────────────────────────────────────────────────────
// 1. Normalized Activity Ingestion & Timeline
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /api/sales/activities/ingest:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Ingest activity event idempotently
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - idempotencyKey
 *               - eventType
 *               - entityType
 *               - entityId
 *             properties:
 *               idempotencyKey:
 *                 type: string
 *               eventType:
 *                 type: string
 *               entityType:
 *                 type: string
 *                 enum: [DEAL, CONTACT, LEAD, CLIENT]
 *               entityId:
 *                 type: string
 *               dealId:
 *                 type: string
 *               contactId:
 *                 type: string
 *               leadId:
 *                 type: string
 *               payload:
 *                 type: object
 *     responses:
 *       200:
 *         description: Activity processed successfully or duplicate returned idempotently
 *       400:
 *         description: Invalid payload
 *       401:
 *         description: Unauthorized
 */
salesExecutionRouter.post(
  "/activities/ingest",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const parsed = ActivityIngestPayloadSchema.parse(req.body);
      const result = await activityProcessingService.ingestActivity(organizationId, parsed);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/activities/timeline:
 *   get:
 *     tags:
 *       - Sales Execution
 *     summary: Get normalized activity timeline
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: dealId
 *         schema:
 *           type: string
 *       - in: query
 *         name: contactId
 *         schema:
 *           type: string
 *       - in: query
 *         name: leadId
 *         schema:
 *           type: string
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *       - in: query
 *         name: cursor
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Timeline events fetched
 */
salesExecutionRouter.get(
  "/activities/timeline",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const parsed = ActivityTimelineFilterSchema.parse(req.query);
      const result = await activityProcessingService.getTimeline(organizationId, parsed);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// 2. AI Meeting Intelligence
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /api/sales/meetings/{id}/prep:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Generate structured AI meeting preparation brief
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
 *         description: Meeting prep brief generated
 */
salesExecutionRouter.post(
  "/meetings/:id/prep",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const meetingId = req.params.id;
      const parsed = MeetingPrepRequestSchema.parse(req.body || {});
      const result = await meetingIntelligenceService.generateMeetingPrep(
        organizationId,
        meetingId,
        parsed
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/meetings/{id}/extract:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Extract structured key points, action items, and decisions from meeting transcript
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
 *               - transcript
 *             properties:
 *               transcript:
 *                 type: string
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Structured meeting intelligence extracted
 */
salesExecutionRouter.post(
  "/meetings/:id/extract",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const meetingId = req.params.id;
      const parsed = MeetingExtractionRequestSchema.parse(req.body);
      const result = await meetingIntelligenceService.extractMeetingIntelligence(
        organizationId,
        meetingId,
        parsed
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/meetings/{id}/intelligence:
 *   get:
 *     tags:
 *       - Sales Execution
 *     summary: Get meeting intelligence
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
 *         description: Meeting intelligence retrieved
 *       404:
 *         description: Meeting intelligence not found
 */
salesExecutionRouter.get(
  "/meetings/:id/intelligence",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const meetingId = req.params.id;
      const result = await meetingIntelligenceService.getMeetingIntelligence(
        organizationId,
        meetingId
      );
      if (!result) return next();
      return res.status(200).json(result);
    } catch (err) {
      return next();
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// 3. Sequences & Enrollments
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /api/sales/sequences:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Create a sales sequence with steps
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Sequence created
 */
salesExecutionRouter.post(
  "/sequences",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const parsed = CreateSequenceSchema.parse(req.body);
      const result = await sequenceEngineService.createSequence(
        organizationId,
        parsed,
        req.user?.userId
      );
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.get(
  "/sequences",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.listSequences(organizationId);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.get(
  "/sequences/:id",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.getSequence(organizationId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/sequences/{id}/enroll:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Enroll entity into sequence
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Enrollment created or returned
 */
salesExecutionRouter.post(
  "/sequences/:id/enroll",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const sequenceId = req.params.id;
      const parsed = EnrollSequenceSchema.parse(req.body);
      const result = await sequenceEngineService.enrollEntity(
        organizationId,
        sequenceId,
        parsed
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/sequences/enrollments/{id}/pause:
 *   patch:
 *     tags:
 *       - Sales Execution
 *     summary: Pause sequence enrollment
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
 *         description: Enrollment paused
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Pause sequence enrollment (POST alias)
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
 *         description: Enrollment paused
 */
salesExecutionRouter.patch(
  "/sequences/enrollments/:id/pause",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.pauseEnrollment(organizationId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.post(
  "/sequences/enrollments/:id/pause",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.pauseEnrollment(organizationId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.post(
  "/sequences/enrollments/:id/resume",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.resumeEnrollment(organizationId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.post(
  "/sequences/enrollments/:id/stop",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.stopEnrollment(
        organizationId,
        req.params.id,
        req.body?.reason
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/sequences/enrollments/{id}/step:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Execute the next sequence step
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
 *         description: Sequence step executed
 */
salesExecutionRouter.post(
  ["/sequences/enrollments/:id/step", "/sequences/enrollments/:id/execute-step"],
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await sequenceEngineService.executeNextStep(
        organizationId,
        req.params.id
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// 4. Adaptive Sales Playbooks
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /api/sales/playbooks:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Create an adaptive sales playbook
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Playbook created
 */
salesExecutionRouter.post(
  "/playbooks",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const parsed = CreatePlaybookSchema.parse(req.body);
      const result = await playbookEngineService.createPlaybook(organizationId, parsed);
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.get(
  "/playbooks",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await playbookEngineService.listPlaybooks(organizationId);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/playbooks/recommendations/{dealId}:
 *   get:
 *     tags:
 *       - Sales Execution
 *     summary: Evaluate and get playbook recommendations for deal context
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: dealId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Contextual playbook recommendations returned
 */
salesExecutionRouter.get(
  "/playbooks/recommendations/:dealId",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const dealId = req.params.dealId;
      const result = await playbookEngineService.evaluatePlaybooksForDeal(
        organizationId,
        dealId
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/playbooks/evaluate:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Evaluate playbook recommendations for a deal context
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - dealId
 *             properties:
 *               dealId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Contextual playbook recommendations returned
 */
salesExecutionRouter.post(
  "/playbooks/evaluate",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const dealId = req.body?.dealId;
      if (!dealId) throw AppError.badRequest("dealId is required");
      const result = await playbookEngineService.evaluatePlaybooksForDeal(
        organizationId,
        dealId
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.post(
  "/playbooks/recommendations/:id/action",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const { action } = req.body;
      if (!["ACCEPT", "DISMISS", "COMPLETE"].includes(action)) {
        throw AppError.badRequest("Action must be ACCEPT, DISMISS, or COMPLETE");
      }
      const result = await playbookEngineService.actionRecommendation(
        organizationId,
        req.params.id,
        action
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// 5. Quotes & E-Sign
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /api/sales/quotes:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Create a sales quote
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Quote created
 */
salesExecutionRouter.post(
  "/quotes",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const parsed = CreateQuoteSchema.parse(req.body);
      const result = await quoteService.createQuote(
        organizationId,
        parsed,
        req.user?.userId
      );
      return res.status(201).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/quotes/{id}:
 *   get:
 *     tags:
 *       - Sales Execution
 *     summary: Retrieve quote details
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
 *         description: Quote details retrieved
 *       404:
 *         description: Quote not found
 */
salesExecutionRouter.get(
  "/quotes/:id",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await quoteService.getQuote(organizationId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/quotes/{id}/approve:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Approve high-discount quote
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
 *         description: Quote approved
 *       403:
 *         description: Forbidden
 */
salesExecutionRouter.post(
  "/quotes/:id/approve",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const userRole = (req.user as any)?.role;
      if (userRole !== "ADMIN" && userRole !== "MANAGER") {
        throw AppError.forbidden("Manager or Admin role required to approve quotes");
      }
      const result = await quoteService.approveQuote(
        organizationId,
        req.params.id,
        req.user!.userId!
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

salesExecutionRouter.post(
  "/quotes/:id/reject",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const userRole = (req.user as any)?.role;
      if (userRole !== "ADMIN" && userRole !== "MANAGER") {
        throw AppError.forbidden("Manager or Admin role required to reject quotes");
      }
      const result = await quoteService.rejectQuote(
        organizationId,
        req.params.id,
        req.body?.reason || "Pricing/discount terms unapproved"
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/quotes/{id}/generate-pdf:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Generate versioned PDF proposal document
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
 *         description: PDF generated and storage URL persisted
 */
salesExecutionRouter.post(
  "/quotes/:id/generate-pdf",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await quoteService.generateQuotePdf(organizationId, req.params.id);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/quotes/{id}/esign:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Dispatch e-sign envelope for quote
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
 *         description: E-sign envelope dispatched
 */
salesExecutionRouter.post(
  ["/quotes/:id/esign", "/quotes/:id/send-esign"],
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      let signers = req.body?.signers;
      if (!Array.isArray(signers) || signers.length === 0) {
        signers = [{ email: (req.user as any)?.email || "customer@example.com", name: "Customer", role: "SIGNER" }];
      }
      const result = await quoteService.initiateESign(
        organizationId,
        req.params.id,
        signers
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/sales/esign/webhook:
 *   post:
 *     tags:
 *       - Sales Execution
 *     summary: Ingest external E-Sign webhook event
 *     responses:
 *       200:
 *         description: Webhook processed idempotently
 */
salesExecutionRouter.post(
  "/esign/webhook",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = ESignWebhookPayloadSchema.parse(req.body);
      const result = await esignWebhookService.handleWebhook(parsed);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

