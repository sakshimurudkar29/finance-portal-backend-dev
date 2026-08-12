import { Router } from "express";
import { z } from "zod";
import { LEAD_SIGNAL_EVENT_TYPES, LEAD_SIGNAL_SOURCES, LeadSignalEventType } from "../contracts/leadSignal.contract";
import { AppError } from "../shared/error";
import { createLeadIntelligenceSnapshot } from "../services/leadIntelligence.service";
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
 *     description: Accepts the frozen LEAD, ACTIVITY, EMAIL, MEETING, WEBHOOK, or TIMELINE signal envelope. `eventType` must be source-qualified, such as `EMAIL.RECEIVED`.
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
 *     summary: Generate a versioned intelligence snapshot for a lead
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Intelligence snapshot, content: { application/json: { schema: { $ref: '#/components/schemas/LeadIntelligenceResponse' } } } }
 *       404: { description: Lead not found }
 */
leadIntelligenceRouter.get("/:leadId", async (req, res, next) => {
  try {
    const data = await createLeadIntelligenceSnapshot(req.user!.organizationId!, req.params.leadId);
    return res.json({ success: true, data });
  } catch (error) {
    if (error instanceof Error && error.message === "Lead not found") return next(AppError.notFound(error.message));
    return next(error);
  }
});
