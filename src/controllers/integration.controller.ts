import { Request, Response, NextFunction } from "express";
import { IntegrationConnectorService } from "../services/integrationConnector.service";
import { AppError } from "../shared/error";

/**
 * GET /api/integrations/connectors
 * Primary endpoint for the Integration Marketplace.
 * Merges catalog metadata with organization's live connection state and dynamic configuration schema.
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

    const userRole = req.user?.role;
    const result = await IntegrationConnectorService.getOrganizationIntegrations(
      organizationId,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/integrations/:id
 * Returns single integration details scoped to the authenticated organization.
 */
export async function getIntegrationByIdHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.getIntegrationById(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json({ integration: result });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations
 * Direct integration creation endpoint scoped to the authenticated organization.
 */
export async function createIntegrationHandler(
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
    const result = await IntegrationConnectorService.createIntegration(
      organizationId,
      req.body,
      userRole
    );

    return res.status(201).json(result);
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

    const userRole = req.user?.role;
    const { provider } = req.params;
    const result = await IntegrationConnectorService.initiateConnect(
      organizationId,
      provider,
      req.body,
      userRole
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

    const userRole = req.user?.role;
    const { id } = req.params;
    const result = await IntegrationConnectorService.updateIntegration(
      organizationId,
      id,
      req.body,
      userRole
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
 * POST /api/integrations/:id/reconnect
 * Reconnects an integration and resets error state.
 */
export async function reconnectIntegrationHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.reconnectIntegration(
      organizationId,
      id,
      req.body,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:id/rotate-credentials
 * Atomically updates and rotates encrypted credentials in the vault.
 */
export async function rotateCredentialsHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.rotateCredentials(
      organizationId,
      id,
      req.body,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:id/execute
 * Executes connector action at the execution boundary using decrypted credentials.
 */
export async function executeConnectorHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.executeConnector(
      organizationId,
      id,
      req.body,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:id/sync
 * Manually triggers a synchronization run for an integration.
 */
export async function syncIntegrationHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.syncIntegration(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json(result);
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

    const userRole = req.user?.role;
    const { id } = req.params;
    const result = await IntegrationConnectorService.disconnectIntegration(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/integrations/:id/schema
 * Discovers available entities and fields from the connected integration.
 */
export async function getIntegrationSchemaHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.getIntegrationSchema(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:id/test
 * Performs dedicated live connection testing for an integration.
 */
export async function testIntegrationHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.testIntegrationConnection(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:id/pause
 * Pauses sync for an integration.
 */
export async function pauseIntegrationHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.pauseIntegration(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json({
      integration: result,
      message: "Integration paused successfully",
    });
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/integrations/:id/resume
 * Resumes sync for an integration.
 */
export async function resumeIntegrationHandler(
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
    const { id } = req.params;
    const result = await IntegrationConnectorService.resumeIntegration(
      organizationId,
      id,
      userRole
    );

    return res.status(200).json({
      integration: result,
      message: "Integration resumed successfully",
    });
  } catch (error) {
    next(error);
  }
}
