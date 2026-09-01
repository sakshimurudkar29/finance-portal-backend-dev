import { Request, Response, NextFunction } from "express";
import { IntegrationMappingService } from "../services/integrationMapping.service";
import { AppError } from "../shared/error";

/**
 * POST /api/v1/integrations/:id/mappings
 * Create a new field mapping for an integration.
 */
export async function createMappingHandler(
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
    const userRole = req.user?.role;
    const result = await IntegrationMappingService.createMapping(
      organizationId,
      id,
      req.body,
      userRole
    );

    return res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/:id/mappings
 * List all field mappings configured for an integration.
 */
export async function listMappingsHandler(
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
    const userRole = req.user?.role;
    const result = await IntegrationMappingService.listMappings(
      organizationId,
      id,
      req.query as any,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/:id/mappings/:mappingId
 * Retrieve single field mapping details by mappingId.
 */
export async function getMappingByIdHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, mappingId } = req.params;
    const userRole = req.user?.role;
    const result = await IntegrationMappingService.getMappingById(
      organizationId,
      id,
      mappingId,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * PATCH /api/v1/integrations/:id/mappings/:mappingId
 * Update an existing field mapping.
 */
export async function updateMappingHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, mappingId } = req.params;
    const userRole = req.user?.role;
    const result = await IntegrationMappingService.updateMapping(
      organizationId,
      id,
      mappingId,
      req.body,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * DELETE /api/v1/integrations/:id/mappings/:mappingId
 * Delete an existing field mapping.
 */
export async function deleteMappingHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, mappingId } = req.params;
    const userRole = req.user?.role;
    const result = await IntegrationMappingService.deleteMapping(
      organizationId,
      id,
      mappingId,
      userRole
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/integrations/:id/mappings/preview
 * Preview a transformation on a sample input value.
 */
export async function previewTransformationHandler(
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
    const userRole = req.user?.role;
    const result = await IntegrationMappingService.previewTransformation(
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


