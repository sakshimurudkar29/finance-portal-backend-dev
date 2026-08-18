import { Router } from "express";
import { z } from "zod";
import { LEAD_SIGNAL_EVENT_TYPES, LEAD_SIGNAL_SOURCES, LeadSignalEventType } from "../contracts/leadSignal.contract";
import { AppError } from "../shared/error";
import { getLatestLeadIntelligenceSnapshot, scoreLeadIntelligence } from "../services/leadIntelligence.service";
import { DuplicateLeadSignalError, persistLeadSignal } from "../services/leadSignal.service";

export const leadIntelligenceRouter = Router();

const signalSchema = z.object({
  leadId: z.string().min(1),
  source: z.enum(LEAD_SIGNAL_SOURCES),
  eventType: z.string().min(1),
  occurredAt: z.coerce.date(),
  idempotencyKey: z.string().trim().min(1).max(255).optional(),
  payload: z.record(z.unknown()).default({}),
});

/**
 * @openapi
 * /lead-intelligence/signals:
 *   post:
 *     tags: [Lead Intelligence]
 *     summary: Persist a canonical CRM lead signal
 *     description: Accepts the frozen LEAD, ACTIVITY, EMAIL, MEETING, WEBHOOK, or TIMELINE signal envelope. `eventType` must be source-qualified, such as `EMAIL.RECEIVED`. Activity persistence emits the durable `lead.signal.created` outbox event automatically; this endpoint only persists a canonical signal.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         schema: { type: string }
 *         description: Required unless supplied as `idempotencyKey` in the request body.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema: { $ref: '#/components/schemas/LeadSignalRequest' }
 *     responses:
 *       201: { description: Signal persisted, content: { application/json: { schema: { $ref: '#/components/schemas/LeadSignalResponse' } } } }
 *       400: { description: Invalid canonical signal }
 *       409: { description: Duplicate idempotency key }
 */
leadIntelligenceRouter.post("/signals", async (req, res, next) => {
  try {
    const body = signalSchema.parse(req.body);
    const idempotencyKey = (req.header("Idempotency-Key") ?? body.idempotencyKey)?.trim();
    if (!idempotencyKey) return next(AppError.badRequest("An Idempotency-Key header or idempotencyKey body field is required."));
    const allowed = LEAD_SIGNAL_EVENT_TYPES[body.source] as readonly string[];
    const [eventSource, eventName] = body.eventType.split(".");
    if (eventSource !== body.source || !allowed.includes(eventName)) {
      return next(AppError.badRequest("eventType must be a supported source-qualified event."));
    }
    const signal = await persistLeadSignal({
      ...body,
      eventType: body.eventType as LeadSignalEventType,
      idempotencyKey,
      organizationId: req.user!.organizationId!,
    });
    return res.status(201).json({ success: true, data: signal });
  } catch (error) {
    if (error instanceof DuplicateLeadSignalError) return next(AppError.conflict(error.message));
    return next(error);
  }
});

/**
 * @openapi
 * /lead-intelligence/{leadId}:
 *   get:
 *     tags: [Lead Intelligence]
 *     summary: Get the latest valid worker-produced intelligence snapshot
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Intelligence snapshot, content: { application/json: { schema: { $ref: '#/components/schemas/LeadIntelligenceResponse' } } } }
 *       404: { description: No snapshot has been produced for this lead }
 */
leadIntelligenceRouter.get("/:leadId", async (req, res, next) => {
  try {
    const data = await getLatestLeadIntelligenceSnapshot(req.user!.organizationId!, req.params.leadId);
    return res.json({ success: true, data });
  } catch (error) {
    if (error instanceof Error && (error.message === "Lead not found" || error.message === "Lead intelligence snapshot not found")) return next(AppError.notFound(error.message));
    return next(error);
  }
});

/**
 * @openapi
 * /lead-intelligence/{leadId}/score-preview:
 *   get:
 *     tags: [Lead Intelligence]
 *     summary: Preview ICP fit, engagement, intent, momentum, and risk without persisting a snapshot
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema: { type: string }
 *       - in: query
 *         name: cadence
 *         required: false
 *         schema: { type: string, example: weekly }
 *         description: Cadence whose configured λ is used. Defaults to weekly.
 *     responses:
 *       200:
 *         description: Current calculated score preview.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean }
 *                 data:
 *                   type: object
 *                   properties:
 *                     total: { type: number, minimum: 0, maximum: 100 }
 *                     fit: { $ref: '#/components/schemas/FitScore' }
 *                     engagement: { $ref: '#/components/schemas/EngagementScore' }
 *                     intent: { $ref: '#/components/schemas/IntentScore' }
 *                     momentum: { $ref: '#/components/schemas/MomentumScore' }
 *                     risk: { $ref: '#/components/schemas/RiskScore' }
 */
leadIntelligenceRouter.get("/:leadId/score-preview", async (req, res, next) => {
  try {
    const cadence = typeof req.query.cadence === "string" ? req.query.cadence : undefined;
    const scoring = await scoreLeadIntelligence(req.user!.organizationId!, req.params.leadId, cadence);
    return res.json({ success: true, data: { total: scoring.total, fit: scoring.fit, engagement: scoring.engagement, intent: scoring.intent, momentum: scoring.momentum, risk: scoring.risk, configVersion: scoring.configVersion } });
  } catch (error) {
    if (error instanceof Error && error.message === "Lead not found") return next(AppError.notFound(error.message));
    return next(error);
  }
});
