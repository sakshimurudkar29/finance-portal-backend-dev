// ────────────────────────────────────────────────────────────────────────────
// integrations.ts — Third-Party CRM Integration Routes (Day 5)
// ────────────────────────────────────────────────────────────────────────────
//
// Exposes sync endpoints for external CRM connectors.
// Currently supports HubSpot; future connectors (Salesforce, Zoho)
// will be added as sibling routes in this file.
//
// All routes require authentication + organization context.
// The router is mounted at `/integrations` in app.ts.
// ────────────────────────────────────────────────────────────────────────────

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import { OAuth2CredentialSchema } from "../services/integration/core/IConnector";
import { HubSpotConnector } from "../services/integration/connectors/hubspot/HubSpotConnector";

export const integrationsRouter = Router();

// ────────────────────────────────────────────────────────────────────────────
// Request Body Schema — Zod Validation
// ────────────────────────────────────────────────────────────────────────────

/**
 * The request body for triggering a HubSpot sync.
 * The frontend must provide the full OAuth2 credential set.
 */
const HubSpotSyncRequestSchema = z.object({
  credential: OAuth2CredentialSchema,
});

// ────────────────────────────────────────────────────────────────────────────
// POST /hubspot/sync — Trigger HubSpot Contact Sync
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/hubspot/sync:
 *   post:
 *     tags: [Integrations]
 *     summary: Trigger a HubSpot CRM contact sync
 *     description: |
 *       Fetches all contacts from a HubSpot CRM account using cursor-based
 *       pagination, normalizes them into the internal lead format, and
 *       upserts them into the database with deduplication and partial
 *       failure tolerance.
 *
 *       Requires a valid OAuth2 credential set for HubSpot. The access
 *       token will be automatically refreshed if expired.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - credential
 *             properties:
 *               credential:
 *                 type: object
 *                 required:
 *                   - authType
 *                   - accessToken
 *                   - refreshToken
 *                   - tokenUrl
 *                   - clientId
 *                   - clientSecret
 *                   - expiresAt
 *                 properties:
 *                   authType:
 *                     type: string
 *                     enum: [oauth2]
 *                     description: Must be "oauth2"
 *                   accessToken:
 *                     type: string
 *                     description: Current HubSpot access token
 *                   refreshToken:
 *                     type: string
 *                     description: Long-lived refresh token for token rotation
 *                   tokenUrl:
 *                     type: string
 *                     format: uri
 *                     example: "https://api.hubapi.com/oauth/v1/token"
 *                     description: HubSpot OAuth2 token endpoint
 *                   clientId:
 *                     type: string
 *                     description: HubSpot OAuth2 application client ID
 *                   clientSecret:
 *                     type: string
 *                     description: HubSpot OAuth2 application client secret
 *                   expiresAt:
 *                     type: string
 *                     format: date-time
 *                     description: ISO 8601 timestamp when the access token expires
 *                   scopes:
 *                     type: string
 *                     description: Optional space-delimited OAuth2 scopes
 *     responses:
 *       200:
 *         description: Sync completed successfully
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
 *                     fetch:
 *                       type: object
 *                       properties:
 *                         totalFetched:
 *                           type: integer
 *                           example: 250
 *                         pagesRequested:
 *                           type: integer
 *                           example: 3
 *                         fetchDurationMs:
 *                           type: integer
 *                           example: 1842
 *                         truncated:
 *                           type: boolean
 *                           example: false
 *                         truncationReason:
 *                           type: string
 *                           nullable: true
 *                     pipeline:
 *                       type: object
 *                       properties:
 *                         totalReceived:
 *                           type: integer
 *                           example: 250
 *                         totalNormalized:
 *                           type: integer
 *                           example: 248
 *                         duplicatesRemoved:
 *                           type: integer
 *                           example: 5
 *                         totalCreated:
 *                           type: integer
 *                           example: 200
 *                         totalUpdated:
 *                           type: integer
 *                           example: 43
 *                         totalFailed:
 *                           type: integer
 *                           example: 2
 *                         errors:
 *                           type: array
 *                           items:
 *                             type: object
 *                             properties:
 *                               externalId:
 *                                 type: string
 *                               message:
 *                                 type: string
 *                               stage:
 *                                 type: string
 *                                 enum: [normalization, validation, upsert]
 *                         batchesProcessed:
 *                           type: integer
 *                           example: 5
 *                         totalDurationMs:
 *                           type: integer
 *                           example: 3250
 *       400:
 *         description: Invalid request body (credential validation failed)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Missing or invalid authentication token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Internal server error during sync
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationsRouter.post(
  "/hubspot/sync",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // ── Extract organization context ────────────────────────────────────
      const organizationId = req.user?.organizationId;

      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required to sync HubSpot contacts.",
          403,
        );
      }

      // ── Validate request body ───────────────────────────────────────────
      const parseResult = HubSpotSyncRequestSchema.safeParse(req.body);

      if (!parseResult.success) {
        const formattedErrors = parseResult.error.errors.map((e) => ({
          path: e.path.join("."),
          message: e.message,
        }));

        logger.warn(
          { organizationId, errors: formattedErrors },
          "HubSpot sync request validation failed",
        );

        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid HubSpot credential payload. Check the request body.",
          400,
          { validationErrors: formattedErrors },
        );
      }

      const { credential } = parseResult.data;

      logger.info(
        { organizationId, userId: req.user?.userId },
        "HubSpot sync triggered via API",
      );

      // ── Instantiate connector & run sync ────────────────────────────────
      const connector = new HubSpotConnector(
        credential,
        async (newTokens) => {
          // In a production system, this callback would persist the
          // refreshed tokens to the encrypted credential store.
          // For now, we log the refresh event for observability.
          logger.info(
            {
              organizationId,
              connectorId: "hubspot",
              newExpiresAt: newTokens.expiresAt,
            },
            "HubSpot OAuth2 tokens refreshed — persistence callback invoked",
          );
        },
      );

      const result = await connector.syncContacts(organizationId);

      // ── Return the result ───────────────────────────────────────────────
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  },
);
