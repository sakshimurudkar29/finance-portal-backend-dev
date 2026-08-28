import { Router } from "express";
import { requireAuth, requireOrganization } from "../middleware/auth";
import {
  connectIntegrationHandler,
  createIntegrationHandler,
  disconnectIntegrationHandler,
  executeConnectorHandler,
  getConnectorsHandler,
  getIntegrationByIdHandler,
  getIntegrationSchemaHandler,
  getIntegrationsHandler,
  oauthCallbackHandler,
  pauseIntegrationHandler,
  reconnectIntegrationHandler,
  resumeIntegrationHandler,
  rotateCredentialsHandler,
  syncIntegrationHandler,
  testIntegrationHandler,
  updateIntegrationHandler,
} from "../controllers/integration.controller";

export const integrationRouter = Router();

/**
 * @openapi
 * /api/integrations/connectors:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve Integration Marketplace connector catalog with live organization connection state and configuration schemas
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Marketplace connectors list
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
integrationRouter.get(
  "/connectors",
  requireAuth,
  requireOrganization,
  getConnectorsHandler
);

/**
 * @openapi
 * /api/integrations:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve list of connected integration instances for current organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of connected integrations
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
integrationRouter.get(
  "/",
  requireAuth,
  requireOrganization,
  getIntegrationsHandler
);

/**
 * @openapi
 * /api/integrations:
 *   post:
 *     tags: [Integrations]
 *     summary: Create / connect a new integration instance for current organization with encrypted credentials
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [provider]
 *             properties:
 *               provider:
 *                 type: string
 *               name:
 *                 type: string
 *               apiKey:
 *                 type: string
 *               apiSecret:
 *                 type: string
 *               webhookSecret:
 *                 type: string
 *               password:
 *                 type: string
 *               customSecrets:
 *                 type: object
 *               baseUrl:
 *                 type: string
 *               config:
 *                 type: object
 *     responses:
 *       201:
 *         description: Integration created and credentials encrypted
 *       400:
 *         description: Bad request
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
integrationRouter.post(
  "/",
  requireAuth,
  requireOrganization,
  createIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}:
 *   get:
 *     tags: [Integrations]
 *     summary: Get single integration details scoped to organization (credentials masked/omitted)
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
 *         description: Integration details
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Integration not found
 */
integrationRouter.get(
  "/:id",
  requireAuth,
  requireOrganization,
  getIntegrationByIdHandler
);

/**
 * @openapi
 * /api/integrations/{provider}/connect:
 *   post:
 *     tags: [Integrations]
 *     summary: Initiate connection or generate OAuth authorization URL for a connector
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: provider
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
 *               name:
 *                 type: string
 *               apiKey:
 *                 type: string
 *               apiSecret:
 *                 type: string
 *               webhookSecret:
 *                 type: string
 *               password:
 *                 type: string
 *               baseUrl:
 *                 type: string
 *               config:
 *                 type: object
 *               redirectUri:
 *                 type: string
 *     responses:
 *       200:
 *         description: Connection initialized or OAuth URL returned
 *       400:
 *         description: Bad request
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Provider not found
 */
integrationRouter.post(
  "/:provider/connect",
  requireAuth,
  requireOrganization,
  connectIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{provider}/callback:
 *   get:
 *     tags: [Integrations]
 *     summary: Complete OAuth 2.0 authorization callback
 *     parameters:
 *       - in: path
 *         name: provider
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: state
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OAuth authorization completed
 *       400:
 *         description: Invalid state or parameters
 *       404:
 *         description: Provider not found
 */
integrationRouter.get(
  "/:provider/callback",
  oauthCallbackHandler
);

/**
 * @openapi
 * /api/integrations/{id}:
 *   patch:
 *     tags: [Integrations]
 *     summary: Update configuration, status, display name, or credentials of an integration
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
 *             properties:
 *               name:
 *                 type: string
 *               isEnabled:
 *                 type: boolean
 *               status:
 *                 type: string
 *                 enum: [ACTIVE, INACTIVE, PENDING_AUTH, ERROR, PAUSED, DISCONNECTED]
 *               config:
 *                 type: object
 *               apiKey:
 *                 type: string
 *               apiSecret:
 *                 type: string
 *               webhookSecret:
 *                 type: string
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Integration updated
 *       400:
 *         description: Invalid status or configuration
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.patch(
  "/:id",
  requireAuth,
  requireOrganization,
  updateIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}/reconnect:
 *   post:
 *     tags: [Integrations]
 *     summary: Reconnect an integration and re-encrypt updated credentials in the vault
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
 *               apiKey:
 *                 type: string
 *               apiSecret:
 *                 type: string
 *               webhookSecret:
 *                 type: string
 *               password:
 *                 type: string
 *               config:
 *                 type: object
 *               redirectUri:
 *                 type: string
 *     responses:
 *       200:
 *         description: Integration reconnected or authorization URL returned
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.post(
  "/:id/reconnect",
  requireAuth,
  requireOrganization,
  reconnectIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}/rotate-credentials:
 *   post:
 *     tags: [Integrations]
 *     summary: Rotate and encrypt credentials in the vault for an integration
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
 *             properties:
 *               apiKey:
 *                 type: string
 *               accessToken:
 *                 type: string
 *               refreshToken:
 *                 type: string
 *               webhookSecret:
 *                 type: string
 *               clientSecret:
 *                 type: string
 *               password:
 *                 type: string
 *               customSecrets:
 *                 type: object
 *     responses:
 *       200:
 *         description: Credentials rotated and encrypted successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.post(
  "/:id/rotate-credentials",
  requireAuth,
  requireOrganization,
  rotateCredentialsHandler
);

/**
 * @openapi
 * /api/integrations/{id}/execute:
 *   post:
 *     tags: [Integrations]
 *     summary: Execute connector action at execution boundary using decrypted credentials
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
 *             required: [action]
 *             properties:
 *               action:
 *                 type: string
 *               payload:
 *                 type: object
 *     responses:
 *       200:
 *         description: Action executed successfully
 *       400:
 *         description: Execution error
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.post(
  "/:id/execute",
  requireAuth,
  requireOrganization,
  executeConnectorHandler
);

/**
 * @openapi
 * /api/integrations/{id}/sync:
 *   post:
 *     tags: [Integrations]
 *     summary: Trigger manual synchronization run for an integration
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
 *         description: Sync triggered successfully
 *       400:
 *         description: Cannot sync integration in error or disconnected state
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.post(
  "/:id/sync",
  requireAuth,
  requireOrganization,
  syncIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}:
 *   delete:
 *     tags: [Integrations]
 *     summary: Disconnect and remove an integration instance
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
 *         description: Integration disconnected
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.delete(
  "/:id",
  requireAuth,
  requireOrganization,
  disconnectIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}/schema:
 *   get:
 *     tags: [Integrations]
 *     summary: Discover schema, entities, and fields available from a connected integration
 *     description: Retrieves real sample JSON from the external provider connector using decrypted credentials, normalizes field paths, data types, nullability, sample values, and pagination metadata for frontend field mapping.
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
 *         description: Discovered schema metadata and fields
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 integrationId:
 *                   type: string
 *                 provider:
 *                   type: string
 *                 fields:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       path:
 *                         type: string
 *                       label:
 *                         type: string
 *                       type:
 *                         type: string
 *                       nullable:
 *                         type: boolean
 *                       required:
 *                         type: boolean
 *                       sampleValue:
 *                         nullable: true
 *                       nestedPath:
 *                         type: string
 *                 entities:
 *                   type: array
 *                   items:
 *                     type: object
 *                 recordCount:
 *                   type: integer
 *                   nullable: true
 *                 pagination:
 *                   type: object
 *                   nullable: true
 *                   properties:
 *                     hasNext:
 *                       type: boolean
 *                     nextCursor:
 *                       type: string
 *                       nullable: true
 *                     pageSize:
 *                       type: integer
 *                       nullable: true
 *                     total:
 *                       type: integer
 *                       nullable: true
 *                 sampledAt:
 *                   type: string
 *                   format: date-time
 *       400:
 *         description: Provider credentials invalid, revoked, unsupported, or connector failure
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.get(
  "/:id/schema",
  requireAuth,
  requireOrganization,
  getIntegrationSchemaHandler
);

/**
 * @openapi
 * /api/integrations/{id}/test:
 *   post:
 *     tags: [Integrations]
 *     summary: Test live connectivity, authentication, and credentials against external provider
 *     description: Decrypts credentials strictly at the connector boundary, executes a lightweight read-only test request, measures response latency, captures provider HTTP status, and normalizes failure categories without exposing secrets.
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
 *         description: Normalized connection test result
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 integrationId:
 *                   type: string
 *                 provider:
 *                   type: string
 *                 status:
 *                   type: string
 *                   enum: [connected, failed, unsupported]
 *                 httpStatus:
 *                   type: integer
 *                   nullable: true
 *                 responseTimeMs:
 *                   type: number
 *                 recordCount:
 *                   type: integer
 *                   nullable: true
 *                 diagnostics:
 *                   type: object
 *                   properties:
 *                     provider:
 *                       type: string
 *                     connector:
 *                       type: string
 *                     httpStatus:
 *                       type: integer
 *                       nullable: true
 *                     responseTimeMs:
 *                       type: number
 *                     recordCount:
 *                       type: integer
 *                       nullable: true
 *                 error:
 *                   type: object
 *                   properties:
 *                     category:
 *                       type: string
 *                       enum: [AUTHENTICATION, TIMEOUT, NETWORK, RATE_LIMIT, CONFIGURATION, UNKNOWN]
 *                     code:
 *                       type: string
 *                     message:
 *                       type: string
 *                     retryable:
 *                       type: boolean
 *                     retryAfterSeconds:
 *                       type: integer
 *                       nullable: true
 *                 testedAt:
 *                   type: string
 *                   format: date-time
 *       400:
 *         description: Bad request (e.g. missing organization context)
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden (insufficient RBAC permissions)
 *       404:
 *         description: Integration not found for this organization
 */
integrationRouter.post(
  "/:id/test",
  requireAuth,
  requireOrganization,
  testIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}/pause:
 *   post:
 *     tags: [Integrations]
 *     summary: Pause synchronization for an integration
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
 *         description: Integration paused
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.post(
  "/:id/pause",
  requireAuth,
  requireOrganization,
  pauseIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}/resume:
 *   post:
 *     tags: [Integrations]
 *     summary: Resume synchronization for an integration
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
 *         description: Integration resumed
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Integration not found
 */
integrationRouter.post(
  "/:id/resume",
  requireAuth,
  requireOrganization,
  resumeIntegrationHandler
);
