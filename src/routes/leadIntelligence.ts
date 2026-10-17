import { randomUUID } from "crypto";
import { Router } from "express";
import { z } from "zod";
import {
  LEAD_SIGNAL_EVENT_TYPES,
  LEAD_SIGNAL_SOURCES,
  LeadSignalEventType,
  LeadSignalSource,
} from "../contracts/leadSignal.contract";
import { AppError } from "../shared/error";
import {
  getLatestLeadIntelligenceSnapshot,
  scoreLeadIntelligence,
} from "../services/leadIntelligence.service";
import {
  DuplicateLeadSignalError,
  persistLeadSignal,
} from "../services/leadSignal.service";

export const leadIntelligenceRouter = Router();

const SOURCE_ALIAS_MAP: Record<string, LeadSignalSource> = {
  LEAD: "LEAD",
  CRM: "LEAD",
  CONTACT: "LEAD",
  DEAL: "LEAD",
  ACTIVITY: "ACTIVITY",
  NOTE: "ACTIVITY",
  TASK: "ACTIVITY",
  MANUAL: "ACTIVITY",
  SOCIAL: "ACTIVITY",
  LINKEDIN: "ACTIVITY",
  EMAIL: "EMAIL",
  MEETING: "MEETING",
  CALENDAR: "MEETING",
  WEBHOOK: "WEBHOOK",
  WEBSITE: "WEBHOOK",
  WEB: "WEBHOOK",
  FORM: "WEBHOOK",
  API: "WEBHOOK",
  SYSTEM: "WEBHOOK",
  OTHER: "WEBHOOK",
  TIMELINE: "TIMELINE",
  WHATSAPP: "WHATSAPP",
  SMS: "WHATSAPP",
  CHAT: "WHATSAPP",
  CALL: "CALL",
  PHONE: "CALL",
  VOICE: "CALL",
};

const DEFAULT_EVENT_BY_SOURCE: Record<LeadSignalSource, string> = {
  LEAD: "CREATED",
  ACTIVITY: "CREATED",
  EMAIL: "RECEIVED",
  MEETING: "SCHEDULED",
  WEBHOOK: "RECEIVED",
  TIMELINE: "ENTRY_CREATED",
  WHATSAPP: "RECEIVED",
  CALL: "COMPLETED",
};

function normalizeSignalInput(raw: unknown, queryLeadId?: unknown): Record<string, unknown> {
  const input =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};

  const leadId =
    typeof input.leadId === "string" && input.leadId.trim()
      ? input.leadId.trim()
      : typeof input.lead_id === "string" && input.lead_id.trim()
      ? input.lead_id.trim()
      : typeof queryLeadId === "string" && queryLeadId.trim()
      ? queryLeadId.trim()
      : input.leadId;

  const rawEventCandidate =
    input.eventType ?? input.type ?? input.signalType ?? input.event;
  let rawSourceCandidate = input.source ?? input.sourceType ?? input.channel;

  if (
    (rawSourceCandidate === undefined || rawSourceCandidate === null || rawSourceCandidate === "") &&
    typeof rawEventCandidate === "string" &&
    rawEventCandidate.includes(".")
  ) {
    rawSourceCandidate = rawEventCandidate.split(".")[0];
  }

  let rawSourceUpper = "";
  let normalizedSource: unknown = rawSourceCandidate;
  if (typeof rawSourceCandidate === "string" && rawSourceCandidate.trim()) {
    rawSourceUpper = rawSourceCandidate.trim().toUpperCase();
    normalizedSource = SOURCE_ALIAS_MAP[rawSourceUpper] ?? rawSourceUpper;
  }

  let normalizedEventType: unknown = rawEventCandidate;
  if (
    typeof normalizedSource === "string" &&
    (LEAD_SIGNAL_SOURCES as readonly string[]).includes(normalizedSource)
  ) {
    const validSource = normalizedSource as LeadSignalSource;
    if (
      rawEventCandidate === undefined ||
      rawEventCandidate === null ||
      (typeof rawEventCandidate === "string" && !rawEventCandidate.trim())
    ) {
      if (
        input.source !== undefined ||
        input.sourceType !== undefined ||
        input.sourceText !== undefined ||
        input.payload !== undefined
      ) {
        normalizedEventType = `${validSource}.${DEFAULT_EVENT_BY_SOURCE[validSource]}`;
      }
    } else if (typeof rawEventCandidate === "string") {
      const trimmedEvent = rawEventCandidate.trim().toUpperCase();
      if (trimmedEvent.includes(".")) {
        const [prefix, ...rest] = trimmedEvent.split(".");
        const eventName = rest
          .join(".")
          .trim()
          .replace(/[\s-]+/g, "_");
        const mappedPrefix = SOURCE_ALIAS_MAP[prefix] ?? prefix;
        if (mappedPrefix === validSource && eventName) {
          normalizedEventType = `${validSource}.${eventName}`;
        } else {
          normalizedEventType = trimmedEvent;
        }
      } else {
        let eventName = trimmedEvent.replace(/[\s-]+/g, "_");
        if (rawSourceUpper && eventName.startsWith(`${rawSourceUpper}_`)) {
          eventName = eventName.slice(rawSourceUpper.length + 1);
        } else if (eventName.startsWith(`${validSource}_`)) {
          eventName = eventName.slice(validSource.length + 1);
        }
        normalizedEventType = eventName
          ? `${validSource}.${eventName}`
          : `${validSource}.${DEFAULT_EVENT_BY_SOURCE[validSource]}`;
      }
    }
  }

  const rawOccurredAt = input.occurredAt ?? input.timestamp;
  const occurredAt =
    rawOccurredAt === undefined || rawOccurredAt === null || rawOccurredAt === ""
      ? new Date()
      : rawOccurredAt;

  const rawIdempotencyKey = input.idempotencyKey;
  const idempotencyKey =
    typeof rawIdempotencyKey === "string" && rawIdempotencyKey.trim() === ""
      ? undefined
      : rawIdempotencyKey ?? undefined;

  const basePayload: Record<string, unknown> =
    input.payload && typeof input.payload === "object" && !Array.isArray(input.payload)
      ? { ...(input.payload as Record<string, unknown>) }
      : input.data && typeof input.data === "object" && !Array.isArray(input.data)
      ? { ...(input.data as Record<string, unknown>) }
      : {};

  for (const extraKey of [
    "pageViews",
    "pricingChecks",
    "demoRequests",
    "sentiment",
    "score",
    "sourceText",
    "sourceType",
    "intentEvidence",
    "aiIntentEvidence",
    "riskEvidence",
    "aiRiskEvidence",
    "metadata",
  ]) {
    if (input[extraKey] !== undefined && basePayload[extraKey] === undefined) {
      basePayload[extraKey] = input[extraKey];
    }
  }

  return {
    leadId,
    source: normalizedSource,
    eventType: normalizedEventType,
    occurredAt,
    idempotencyKey,
    payload: basePayload,
  };
}

const signalSchema = z.object({
  leadId: z.string().trim().min(1),
  source: z.enum(LEAD_SIGNAL_SOURCES),
  eventType: z.string().trim().min(1),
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
 *     description: Accepts the frozen LEAD, ACTIVITY, EMAIL, MEETING, WEBHOOK, TIMELINE, WHATSAPP, or CALL signal envelope. `eventType` must be source-qualified, such as `EMAIL.RECEIVED`. Activity persistence emits the durable `lead.signal.created` outbox event automatically; this endpoint only persists a canonical signal.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         schema: { type: string }
 *         description: Optional if supplied as `idempotencyKey` in the request body; auto-generated if omitted.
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
    const normalizedInput = normalizeSignalInput(req.body, req.query?.leadId);
    const body = signalSchema.parse(normalizedInput);
    const idempotencyKey =
      (req.header("Idempotency-Key") ?? body.idempotencyKey)?.trim() || randomUUID();

    const [eventSource, ...eventParts] = body.eventType.split(".");
    const eventName = eventParts.join(".").trim();
    const allowed = LEAD_SIGNAL_EVENT_TYPES[body.source] as readonly string[];
    if (
      eventSource !== body.source ||
      !eventName ||
      (!allowed.includes(eventName) && !/^[A-Z0-9_]+$/.test(eventName))
    ) {
      return next(
        AppError.badRequest("eventType must be a supported source-qualified event.")
      );
    }

    const signal = await persistLeadSignal({
      ...body,
      eventType: body.eventType as LeadSignalEventType,
      idempotencyKey,
      organizationId: req.user!.organizationId!,
    });
    return res.status(201).json({ success: true, data: signal });
  } catch (error) {
    if (error instanceof DuplicateLeadSignalError) {
      return next(AppError.conflict(error.message));
    }
    if (
      error instanceof Error &&
      (error.message === "Lead does not belong to the supplied organization." ||
        error.message === "Lead not found")
    ) {
      return next(AppError.notFound(error.message));
    }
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
    const data = await getLatestLeadIntelligenceSnapshot(
      req.user!.organizationId!,
      req.params.leadId
    );
    return res.json({ success: true, data });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "Lead not found" ||
        error.message === "Lead intelligence snapshot not found")
    ) {
      return next(AppError.notFound(error.message));
    }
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
