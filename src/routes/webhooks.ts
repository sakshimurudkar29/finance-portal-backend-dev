// ────────────────────────────────────────────────────────────────────────────
// webhooks.ts — Centralized Webhook Ingress Router (Day 6 — D6)
// ────────────────────────────────────────────────────────────────────────────
//
// Exposes a public `POST /webhooks/:provider` endpoint that:
//   1. Captures the raw body for HMAC-SHA256 signature verification.
//   2. Verifies the signature before any JSON parsing occurs.
//   3. Validates the envelope schema (source, event, payload).
//   4. Dispatches the event through the central WebhookDispatcherService
//      which enforces idempotency and routes to the correct handler.
//
// This router is mounted **before** express.json() in app.ts so the raw
// body is available for signature computation.
// ────────────────────────────────────────────────────────────────────────────

import { Router, Request, Response, NextFunction } from "express";
import express from "express";
import { randomUUID } from "crypto";

import { webhookDispatcher } from "../services/webhook/webhookDispatcher.service";
import { webhookPayloadService } from "../services/webhook/webhookPayload.service";
import { webhookResponseService } from "../services/webhook/webhookResponse.service";
import { validateWebhookEnvelope } from "../validators/webhook.validator";
import { AppError, ErrorCode } from "../shared/error";
import { logger } from "../shared/logger";
import { WebhookSource } from "../types/webhook";

export const webhooksRouter = Router();

// ────────────────────────────────────────────────────────────────────────────
// Middleware — Raw body capture for HMAC verification
// ────────────────────────────────────────────────────────────────────────────

/**
 * We parse the body as raw Buffer first so we can verify the HMAC signature
 * against the exact bytes the provider sent. The parsed JSON is then attached
 * to `req.body` after verification succeeds.
 */
webhooksRouter.use(
  express.raw({ type: "application/json", limit: "1mb" })
);

// ────────────────────────────────────────────────────────────────────────────
// POST /webhooks/:provider — Primary ingress endpoint
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /webhooks/{provider}:
 *   post:
 *     tags:
 *       - Webhooks
 *     summary: Receive and process an inbound webhook event from an external provider
 *     description: |
 *       Centralized, zero-trust ingress endpoint for all external webhook events.
 *
 *       **Security**: Every request is verified using an HMAC-SHA256 signature
 *       (`x-webhook-signature` header) computed over the raw request body with
 *       the server's `WEBHOOK_SECRET`. Requests with missing or invalid
 *       signatures are rejected with `401 Unauthorized`.
 *
 *       **Idempotency**: The dispatcher maintains a time-bounded cache keyed on
 *       `source + metadata.requestId`. If a provider delivers the same event
 *       twice, the second delivery returns the cached response and no handler
 *       logic executes again.
 *
 *       **Routing**: The `{provider}` path parameter is resolved to a
 *       registered `WebhookHandler` via the dispatcher registry. If no handler
 *       exists for the provider, a `400 Bad Request` is returned.
 *
 *       Supported providers:
 *       CRM, FACEBOOK, GOOGLE, WEBSITE, FINANCE, PAYMENTS, INVOICE,
 *       HR, ATTENDANCE, EMPLOYEE, LEAVE, PROJECT, TASK, MEETING,
 *       MARKETING, COMMUNICATION, NOTIFICATION, DASHBOARD, ANALYTICS,
 *       INSIGHTS
 *
 *     operationId: receiveProviderWebhook
 *     security: []
 *
 *     parameters:
 *       - in: path
 *         name: provider
 *         required: true
 *         schema:
 *           type: string
 *           example: crm
 *         description: |
 *           The webhook source/provider identifier (case-insensitive).
 *           Must match one of the registered provider names.
 *
 *       - in: header
 *         name: x-webhook-signature
 *         required: true
 *         schema:
 *           type: string
 *         description: |
 *           HMAC-SHA256 hex digest of the raw request body, computed with the
 *           shared webhook secret.
 *
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - source
 *               - event
 *               - payload
 *             properties:
 *               source:
 *                 type: string
 *                 description: Must match the `{provider}` path parameter (case-insensitive).
 *                 example: CRM
 *               event:
 *                 type: string
 *                 description: The event type identifier.
 *                 example: LEAD_CREATED
 *               payload:
 *                 type: object
 *                 additionalProperties: true
 *                 description: The event-specific data payload.
 *               metadata:
 *                 type: object
 *                 properties:
 *                   organizationId:
 *                     type: string
 *                     example: org_123456
 *                   externalId:
 *                     type: string
 *                     example: ext_lead_001
 *                   requestId:
 *                     type: string
 *                     description: |
 *                       Client-supplied idempotency key. If omitted, the server
 *                       generates a UUID v4.
 *                     example: req_abc123
 *                   timestamp:
 *                     type: string
 *                     format: date-time
 *                     example: "2026-08-27T12:00:00Z"
 *
 *     responses:
 *       200:
 *         description: Webhook event accepted and processed (or deduplicated).
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 requestId:
 *                   type: string
 *                   example: req_abc123
 *                 message:
 *                   type: string
 *                   example: Webhook processed successfully.
 *                 data:
 *                   type: object
 *                   nullable: true
 *
 *       400:
 *         description: |
 *           Bad request — unknown provider, malformed envelope, or unsupported event.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *
 *       401:
 *         description: |
 *           Unauthorized — missing or invalid HMAC-SHA256 signature.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *
 *       404:
 *         description: |
 *           No handler registered for the resolved provider/source.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *
 *       500:
 *         description: Internal processing error.
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
webhooksRouter.post(
  "/:provider",
  async (req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();

    try {
      // ── 1. Resolve provider from URL param ─────────────────────────────
      const providerParam = req.params.provider;
      const source: WebhookSource =
        webhookDispatcher.resolveProvider(providerParam);

      // ── 2. Extract raw body and signature ──────────────────────────────
      const rawBody: Buffer | string =
        Buffer.isBuffer(req.body) ? req.body : JSON.stringify(req.body);

      const signature = String(
        req.headers["x-webhook-signature"] ??
          req.headers["signature"] ??
          ""
      );

      // ── 3. HMAC-SHA256 zero-trust verification ─────────────────────────
      const isValid = webhookDispatcher.verifySignature(rawBody, signature);

      if (!isValid) {
        logger.warn(
          { provider: providerParam, requestId },
          "Webhook signature verification failed."
        );
        throw new AppError(
          ErrorCode.UNAUTHORIZED,
          "Invalid webhook signature — request rejected.",
          401
        );
      }

      // ── 4. Parse & validate envelope ───────────────────────────────────
      const parsedBody =
        Buffer.isBuffer(req.body)
          ? JSON.parse(req.body.toString("utf-8"))
          : req.body;

      const envelope = validateWebhookEnvelope(parsedBody);

      // ── 5. Build dispatch request ──────────────────────────────────────
      const organizationId = webhookPayloadService.organizationId(
        envelope,
        envelope.metadata?.organizationId ?? ""
      );

      const dispatchRequest = webhookPayloadService.build(
        organizationId,
        envelope
      );

      // ── 6. Dispatch (with idempotency) ─────────────────────────────────
      const response = await webhookDispatcher.dispatch(dispatchRequest);

      // ── 7. Respond ─────────────────────────────────────────────────────
      const body = response.success
        ? webhookResponseService.success({
            success: true,
            processed: response.processed,
            requestId: dispatchRequest.requestId,
            source: dispatchRequest.source,
            event: dispatchRequest.event,
            data: response.data,
          })
        : webhookResponseService.failure(
            dispatchRequest.requestId,
            response.message
          );

      return res.status(response.success ? 200 : 500).json(body);
    } catch (error) {
      return next(error);
    }
  }
);

// ────────────────────────────────────────────────────────────────────────────
// GET /webhooks/health — Registry health / introspection
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /webhooks/health:
 *   get:
 *     tags:
 *       - Webhooks
 *     summary: Webhook subsystem health check
 *     description: |
 *       Returns the list of currently registered webhook handlers and the
 *       size of the in-memory idempotency cache. Useful for operational
 *       monitoring and debugging.
 *     operationId: webhookHealth
 *     security: []
 *     responses:
 *       200:
 *         description: Webhook subsystem is operational.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: string
 *                   example: ok
 *                 registeredHandlers:
 *                   type: integer
 *                   example: 9
 *                 handlers:
 *                   type: array
 *                   items:
 *                     type: string
 *                   example: ["CRM", "FINANCE", "HR"]
 *                 idempotencyCacheSize:
 *                   type: integer
 *                   example: 42
 */
webhooksRouter.get(
  "/health",
  (_req: Request, res: Response) => {
    const registered = webhookDispatcher.handlers();
    return res.json({
      status: "ok",
      registeredHandlers: registered.length,
      handlers: registered.map((h) => h.source),
      idempotencyCacheSize: webhookDispatcher.idempotencyCacheSize(),
    });
  }
);
