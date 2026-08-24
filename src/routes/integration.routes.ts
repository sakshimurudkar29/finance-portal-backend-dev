import { Router } from "express";
import { requireAuth, requireOrganization } from "../middleware/auth";
import {
  connectIntegrationHandler,
  disconnectIntegrationHandler,
  getConnectorsHandler,
  getIntegrationsHandler,
  oauthCallbackHandler,
  updateIntegrationHandler,
} from "../controllers/integration.controller";

export const integrationRouter = Router();

/**
 * @openapi
 * /api/integrations/connectors:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve Integration Marketplace connector catalog with live organization connection state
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
 */
integrationRouter.get(
  "/",
  requireAuth,
  requireOrganization,
  getIntegrationsHandler
);

/**
 * @openapi
 * /api/integrations/{provider}/connect:
 *   post:
 *     tags: [Integrations]
 *     summary: Initiate connection or generate OAuth authorization URL for a connector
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
 *     summary: Update configuration, status, or display name of an integration
 */
integrationRouter.patch(
  "/:id",
  requireAuth,
  requireOrganization,
  updateIntegrationHandler
);

/**
 * @openapi
 * /api/integrations/{id}:
 *   delete:
 *     tags: [Integrations]
 *     summary: Disconnect and remove an integration instance
 */
integrationRouter.delete(
  "/:id",
  requireAuth,
  requireOrganization,
  disconnectIntegrationHandler
);

