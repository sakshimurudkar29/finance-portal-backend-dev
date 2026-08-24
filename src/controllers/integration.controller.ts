import { Request, Response, NextFunction } from "express";
import { IntegrationConnectorService } from "../services/integrationConnector.service";
import { AppError } from "../shared/error";

/**
 * GET /api/integrations/connectors
 * Primary endpoint for the Integration Marketplace.
 * Merges catalog metadata with organization's live connection state and computed permissions.
 */
export async function getConnectorsHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const userRole = req.user?.role;
    const result = await IntegrationConnectorService.getMarketplaceConnectors(
      organizationId,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/integrations
 * Returns only the configured integration instances belonging to the authenticated organization.
 */
export async function getIntegrationsHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const result = await IntegrationConnectorService.getOrganizationIntegrations(
      organizationId
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:provider/connect
 * Initiates connection for a connector (returns OAuth authorizationUrl or creates record).
 */
export async function connectIntegrationHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { provider } = req.params;
    const result = await IntegrationConnectorService.initiateConnect(
      organizationId,
      provider,
      req.body
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/integrations/:provider/callback
 * OAuth callback handler. Exchanges code and stores tokens.
 */
export async function oauthCallbackHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { provider } = req.params;
    const { code, state } = req.query;

    if (!code || typeof code !== "string" || !state || typeof state !== "string") {
      return next(AppError.badRequest("Missing code or state in OAuth callback query"));
    }

    const result = await IntegrationConnectorService.handleOAuthCallback(
      provider,
      code,
      state
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/integrations/:id
 * Updates an integration record (name, isEnabled, status, config) scoped to organization.
 */
export async function updateIntegrationHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id } = req.params;
    const result = await IntegrationConnectorService.updateIntegration(
      organizationId,
      id,
      req.body
    );

    return res.status(200).json({
      integration: result,
      message: "Integration updated successfully",
    });
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/integrations/:id
 * Disconnects / deletes an integration scoped to organization.
 */
export async function disconnectIntegrationHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id } = req.params;
    const result = await IntegrationConnectorService.disconnectIntegration(
      organizationId,
      id
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

