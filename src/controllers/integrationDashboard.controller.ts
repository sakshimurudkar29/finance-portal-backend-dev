import { Request, Response, NextFunction } from "express";
import { IntegrationDashboardService } from "../services/integrationDashboard.service";
import { AppError } from "../shared/error";

/**
 * GET /api/v1/integrations/:id/dashboard
 * Retrieve health, aggregate counters, and recent runs/failures for a specific integration.
 */
export async function getIntegrationDashboardHandler(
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
    const result = await IntegrationDashboardService.getIntegrationDashboard(
      organizationId,
      id
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/dashboard
 * Retrieve organization-wide integration health and aggregate sync counters.
 */
export async function getAllIntegrationsDashboardHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const result = await IntegrationDashboardService.getAllIntegrationsDashboard(
      organizationId
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

