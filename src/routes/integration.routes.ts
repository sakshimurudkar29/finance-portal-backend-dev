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
  testConnectionPreflightHandler,
  updateIntegrationHandler,
} from "../controllers/integration.controller";
import {
  createMappingHandler,
  deleteMappingHandler,
  getMappingByIdHandler,
  listMappingsHandler,
  previewTransformationHandler,
  updateMappingHandler,
} from "../controllers/integrationMapping.controller";
import {
  connectIntegrationSchema,
  createIntegrationSchema,
  executeConnectorSchema,
  integrationIdParamSchema,
  listIntegrationsQuerySchema,
  oauthCallbackQuerySchema,
  providerParamSchema,
  reconnectIntegrationSchema,
  rotateCredentialsSchema,
  updateIntegrationSchema,
  validateRequest,
} from "../validators/integration.validator";
import {
  cancelSyncRunHandler,
  getSyncErrorDetailHandler,
  getSyncRunByIdHandler,
  listSyncErrorsByIntegrationHandler,
  listSyncErrorsByRunHandler,
  listSyncRunsHandler,
  retrySyncErrorHandler,
} from "../controllers/syncRun.controller";
import {
  getAllIntegrationsDashboardHandler,
  getIntegrationDashboardHandler,
} from "../controllers/integrationDashboard.controller";
import {
  createMappingSchema,
  listMappingsQuerySchema as listMappingsQueryZodSchema,
  mappingIdParamSchema,
  previewTransformationSchema,
  updateMappingSchema,
} from "../validators/integrationMapping.validator";
import {
  listSyncErrorsQuerySchema,
  listSyncRunsQuerySchema,
  syncErrorIdParamSchema,
  syncRunIdParamSchema,
} from "../validators/syncRun.validator";

export const integrationRouter = Router();

/**
 * @openapi
 * /api/v1/integrations/connectors:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve Integration Marketplace connector catalog with live organization connection state and configuration schemas
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ACTIVE, INACTIVE, PENDING_AUTH, ERROR, PAUSED, DISCONNECTED]
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *           enum: [CRM, ERP, ACCOUNTING, MARKETING, COMMUNICATION, ECOMMERCE, PAYMENT, STORAGE, CUSTOM]
 *       - in: query
 *         name: provider
 *         schema:
 *           type: string
 *           enum: [HUBSPOT, SALESFORCE, ZOHO, SHOPIFY, STRIPE, RAZORPAY, GOOGLE_WORKSPACE, META_WHATSAPP, SLACK, CUSTOM_WEBHOOK, CUSTOM_API]
 *     responses:
 *       200:
 *         description: Marketplace connectors list
 *       400:
 *         description: Request validation failed
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/connectors",
  requireAuth,
  requireOrganization,
  validateRequest({ query: listIntegrationsQuerySchema }),
  getConnectorsHandler
);

/**
 * @openapi
 * /api/v1/integrations:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve list of connected integration instances for current organization
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ACTIVE, INACTIVE, PENDING_AUTH, ERROR, PAUSED, DISCONNECTED]
 *       - in: query
 *         name: category
 *         schema:
 *           type: string
 *           enum: [CRM, ERP, ACCOUNTING, MARKETING, COMMUNICATION, ECOMMERCE, PAYMENT, STORAGE, CUSTOM]
 *     responses:
 *       200:
 *         description: List of connected integrations
 *       400:
 *         description: Request validation failed
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/",
  requireAuth,
  requireOrganization,
  validateRequest({ query: listIntegrationsQuerySchema }),
  getIntegrationsHandler
);

/**
 * @openapi
 * /api/v1/integrations/dashboard:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve organization-wide integration health and aggregate sync counters
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Organization integrations dashboard overview
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AllIntegrationsDashboardResponse'
 *       401:
 *         description: Unauthorized
 */
integrationRouter.get(
  "/dashboard",
  requireAuth,
  requireOrganization,
  getAllIntegrationsDashboardHandler
);

/**
 * @openapi
 * /api/v1/integrations:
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
 *                 enum: [HUBSPOT, SALESFORCE, ZOHO, SHOPIFY, STRIPE, RAZORPAY, GOOGLE_WORKSPACE, META_WHATSAPP, SLACK, CUSTOM_WEBHOOK, CUSTOM_API]
 *               name:
 *                 type: string
 *               authType:
 *                 type: string
 *                 enum: [OAUTH2, API_KEY, BEARER_TOKEN, BASIC_AUTH, WEBHOOK_SECRET, CUSTOM]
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
 *                 format: uri
 *               config:
 *                 type: object
 *               redirectUri:
 *                 type: string
 *                 format: uri
 *     responses:
 *       201:
 *         description: Integration created and credentials encrypted
 *       400:
 *         description: Validation error or malformed payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/",
  requireAuth,
  requireOrganization,
  validateRequest({ body: createIntegrationSchema }),
  createIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/test-connection:
 *   post:
 *     tags: [Integrations]
 *     summary: Pre-flight connection test — validate credentials without saving
 *     description: Tests provider connectivity using supplied credentials without creating an integration record. Useful for "Test Connection" buttons in setup wizards.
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
 *                 enum: [STRIPE, RAZORPAY, HUBSPOT, SALESFORCE, ZOHO, SLACK, GOOGLE_WORKSPACE, META_WHATSAPP, CUSTOM_API, CUSTOM_WEBHOOK]
 *               apiKey:
 *                 type: string
 *               accessToken:
 *                 type: string
 *               refreshToken:
 *                 type: string
 *               webhookSecret:
 *                 type: string
 *               clientId:
 *                 type: string
 *               clientSecret:
 *                 type: string
 *               password:
 *                 type: string
 *               customSecrets:
 *                 type: object
 *               config:
 *                 type: object
 *                 description: Provider-specific config (e.g. instanceUrl for Salesforce, phoneNumberId for WhatsApp)
 *     responses:
 *       200:
 *         description: Connection test result (success or failure with diagnostics)
 *       400:
 *         description: Missing provider or required credentials
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden
 */
integrationRouter.post(
  "/test-connection",
  requireAuth,
  requireOrganization,
  testConnectionPreflightHandler
);

/**
 * @openapi
 * /api/integrations/{id}:
 * /api/v1/integrations/{id}:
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
 *       400:
 *         description: Invalid integration ID
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/:id",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  getIntegrationByIdHandler
);

/**
 * @openapi
 * /api/v1/integrations/{provider}/connect:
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
 *           enum: [HUBSPOT, SALESFORCE, ZOHO, SHOPIFY, STRIPE, RAZORPAY, GOOGLE_WORKSPACE, META_WHATSAPP, SLACK, CUSTOM_WEBHOOK, CUSTOM_API]
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               authType:
 *                 type: string
 *                 enum: [OAUTH2, API_KEY, BEARER_TOKEN, BASIC_AUTH, WEBHOOK_SECRET, CUSTOM]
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
 *                 format: uri
 *               config:
 *                 type: object
 *               redirectUri:
 *                 type: string
 *                 format: uri
 *     responses:
 *       200:
 *         description: Connection initialized or OAuth URL returned
 *       400:
 *         description: Validation error or invalid payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Provider not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:provider/connect",
  requireAuth,
  requireOrganization,
  validateRequest({ params: providerParamSchema, body: connectIntegrationSchema }),
  connectIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{provider}/callback:
 *   get:
 *     tags: [Integrations]
 *     summary: Complete OAuth 2.0 authorization callback
 *     parameters:
 *       - in: path
 *         name: provider
 *         required: true
 *         schema:
 *           type: string
 *           enum: [HUBSPOT, SALESFORCE, ZOHO, SHOPIFY, STRIPE, RAZORPAY, GOOGLE_WORKSPACE, META_WHATSAPP, SLACK, CUSTOM_WEBHOOK, CUSTOM_API]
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
 *         description: Invalid state, code, or parameters
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Provider not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/:provider/callback",
  validateRequest({ params: providerParamSchema, query: oauthCallbackQuerySchema }),
  oauthCallbackHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}:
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
 *               customSecrets:
 *                 type: object
 *     responses:
 *       200:
 *         description: Integration updated
 *       400:
 *         description: Invalid status, configuration, or payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.patch(
  "/:id",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, body: updateIntegrationSchema }),
  updateIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/reconnect:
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
 *               customSecrets:
 *                 type: object
 *               baseUrl:
 *                 type: string
 *                 format: uri
 *               config:
 *                 type: object
 *               redirectUri:
 *                 type: string
 *                 format: uri
 *     responses:
 *       200:
 *         description: Integration reconnected or authorization URL returned
 *       400:
 *         description: Validation error or invalid payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/reconnect",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, body: reconnectIntegrationSchema }),
  reconnectIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/rotate-credentials:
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
 *               tokenExpiresAt:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Credentials rotated and encrypted successfully
 *       400:
 *         description: Validation error or missing credentials
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/rotate-credentials",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, body: rotateCredentialsSchema }),
  rotateCredentialsHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/execute:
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
 *         description: Execution error or invalid payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/execute",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, body: executeConnectorSchema }),
  executeConnectorHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync:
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/sync",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  syncIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}:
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
 *       400:
 *         description: Invalid integration ID
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.delete(
  "/:id",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  disconnectIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/schema:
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
 *                     $ref: '#/components/schemas/DiscoveredField'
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
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/:id/schema",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  getIntegrationSchemaHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/test:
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
 *         description: Bad request
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/test",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  testIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/pause:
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
 *       400:
 *         description: Invalid integration ID
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/pause",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  pauseIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/resume:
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
 *       400:
 *         description: Invalid integration ID
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/resume",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  resumeIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/mappings:
 *   post:
 *     tags: [Integrations]
 *     summary: Create a new field mapping for an integration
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
 *             $ref: '#/components/schemas/CreateMappingRequest'
 *     responses:
 *       201:
 *         description: Mapping created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 mapping:
 *                   $ref: '#/components/schemas/IntegrationMapping'
 *       400:
 *         description: Validation error or invalid entity/field reference
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/mappings",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, body: createMappingSchema }),
  createMappingHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/mappings:
 *   get:
 *     tags: [Integrations]
 *     summary: List all configured field mappings for an integration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: sourceEntity
 *         schema:
 *           type: string
 *       - in: query
 *         name: targetEntity
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ACTIVE, INACTIVE, PENDING, ERROR]
 *     responses:
 *       200:
 *         description: Field mappings list
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 mappings:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/IntegrationMapping'
 *                 total:
 *                   type: integer
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/:id/mappings",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, query: listMappingsQueryZodSchema }),
  listMappingsHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/mappings/{mappingId}:
 *   get:
 *     tags: [Integrations]
 *     summary: Get single field mapping by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: mappingId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Field mapping details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 mapping:
 *                   $ref: '#/components/schemas/IntegrationMapping'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Mapping not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.get(
  "/:id/mappings/:mappingId",
  requireAuth,
  requireOrganization,
  validateRequest({ params: mappingIdParamSchema }),
  getMappingByIdHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/mappings/{mappingId}:
 *   patch:
 *     tags: [Integrations]
 *     summary: Update an existing field mapping
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: mappingId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/UpdateMappingRequest'
 *     responses:
 *       200:
 *         description: Field mapping updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 mapping:
 *                   $ref: '#/components/schemas/IntegrationMapping'
 *       400:
 *         description: Validation error or invalid entity/field reference
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Mapping not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.patch(
  "/:id/mappings/:mappingId",
  requireAuth,
  requireOrganization,
  validateRequest({ params: mappingIdParamSchema, body: updateMappingSchema }),
  updateMappingHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/mappings/{mappingId}:
 *   delete:
 *     tags: [Integrations]
 *     summary: Delete a field mapping
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: mappingId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Mapping deleted successfully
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
 *                   example: Mapping deleted successfully
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Mapping not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.delete(
  "/:id/mappings/:mappingId",
  requireAuth,
  requireOrganization,
  validateRequest({ params: mappingIdParamSchema }),
  deleteMappingHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/mappings/preview:
 *   post:
 *     tags: [Integrations]
 *     summary: Preview transformation execution on sample input value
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
 *             $ref: '#/components/schemas/PreviewTransformationRequest'
 *     responses:
 *       200:
 *         description: Transformation preview result
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/PreviewTransformationResponse'
 *       400:
 *         description: Invalid transformation parameters or input
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
integrationRouter.post(
  "/:id/mappings/preview",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, body: previewTransformationSchema }),
  previewTransformationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-runs:
 *   get:
 *     tags: [Integrations]
 *     summary: List sync runs for an integration with filtering and pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, RUNNING, SUCCESS, COMPLETED, PARTIAL_SUCCESS, FAILED, CANCELLED]
 *     responses:
 *       200:
 *         description: Paginated sync runs list
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SyncRunListResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Integration not found
 */
integrationRouter.get(
  "/:id/sync-runs",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, query: listSyncRunsQuerySchema }),
  listSyncRunsHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-runs/{runId}:
 *   get:
 *     tags: [Integrations]
 *     summary: Get detailed information for a specific sync run
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Detailed sync run
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SyncRunResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: SyncRun or Integration not found
 */
integrationRouter.get(
  "/:id/sync-runs/:runId",
  requireAuth,
  requireOrganization,
  validateRequest({ params: syncRunIdParamSchema }),
  getSyncRunByIdHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-runs/{runId}/cancel:
 *   post:
 *     tags: [Integrations]
 *     summary: Cancel an ongoing sync run
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Sync run cancelled
 *       400:
 *         description: Cannot cancel finished run
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Sync run not found
 */
integrationRouter.post(
  "/:id/sync-runs/:runId/cancel",
  requireAuth,
  requireOrganization,
  validateRequest({ params: syncRunIdParamSchema }),
  cancelSyncRunHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-runs/{runId}/errors:
 *   get:
 *     tags: [Integrations]
 *     summary: List record-level sync errors for a specific run
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: runId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: retryable
 *         schema:
 *           type: boolean
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: Paginated sync errors
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SyncErrorListResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Sync run not found
 */
integrationRouter.get(
  "/:id/sync-runs/:runId/errors",
  requireAuth,
  requireOrganization,
  validateRequest({ params: syncRunIdParamSchema, query: listSyncErrorsQuerySchema }),
  listSyncErrorsByRunHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-errors:
 *   get:
 *     tags: [Integrations]
 *     summary: List all sync errors across an integration
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: retryable
 *         schema:
 *           type: boolean
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: Paginated integration sync errors
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SyncErrorListResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Integration not found
 */
integrationRouter.get(
  "/:id/sync-errors",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema, query: listSyncErrorsQuerySchema }),
  listSyncErrorsByIntegrationHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/dashboard:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve health, aggregate counters, and recent history for an integration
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
 *         description: Integration dashboard detail
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/IntegrationDashboardResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Integration not found
 */
integrationRouter.get(
  "/:id/dashboard",
  requireAuth,
  requireOrganization,
  validateRequest({ params: integrationIdParamSchema }),
  getIntegrationDashboardHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-errors/{errorId}:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve detail of a specific sync error with retryability classification
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: errorId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Sync error detail
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/SyncErrorResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Sync error not found
 */
integrationRouter.get(
  "/:id/sync-errors/:errorId",
  requireAuth,
  requireOrganization,
  validateRequest({ params: syncErrorIdParamSchema }),
  getSyncErrorDetailHandler
);

/**
 * @openapi
 * /api/v1/integrations/{id}/sync-errors/{errorId}/retry:
 *   post:
 *     tags: [Integrations]
 *     summary: Retry a sync error with strict backend retryability verification
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: errorId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Sync error retry initiated
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/RetrySyncErrorResponse'
 *       400:
 *         description: Error is non-retryable
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Sync error not found
 */
integrationRouter.post(
  "/:id/sync-errors/:errorId/retry",
  requireAuth,
  requireOrganization,
  validateRequest({ params: syncErrorIdParamSchema }),
  retrySyncErrorHandler
);




