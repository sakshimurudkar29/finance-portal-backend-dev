import { Request, Response, NextFunction } from "express";
import { SyncRunService } from "../services/syncRun.service";
import { AppError } from "../shared/error";

/**
 * GET /api/v1/integrations/:id/sync-runs
 * List all sync runs for an integration with filtering and pagination.
 */
export async function listSyncRunsHandler(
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
    const result = await SyncRunService.listSyncRuns(
      organizationId,
      id,
      req.query as any
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/:id/sync-runs/:runId
 * Retrieve detailed information for a specific sync run.
 */
export async function getSyncRunByIdHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, runId } = req.params;
    const result = await SyncRunService.getSyncRunById(
      organizationId,
      id,
      runId
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/integrations/:id/sync-runs/:runId/cancel
 * Cancel an ongoing sync run.
 */
export async function cancelSyncRunHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, runId } = req.params;
    const result = await SyncRunService.cancelSyncRun(
      organizationId,
      id,
      runId
    );

    return res.status(200).json({
      success: true,
      message: "Sync run cancelled successfully",
      syncRun: result,
    });
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/:id/sync-runs/:runId/errors
 * List sync errors for a specific sync run.
 */
export async function listSyncErrorsByRunHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, runId } = req.params;
    const result = await SyncRunService.listSyncErrorsByRun(
      organizationId,
      id,
      runId,
      req.query as any
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/:id/sync-errors
 * List all sync errors across an entire integration.
 */
export async function listSyncErrorsByIntegrationHandler(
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
    const result = await SyncRunService.listSyncErrorsByIntegration(
      organizationId,
      id,
      req.query as any
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * GET /api/v1/integrations/:id/sync-errors/:errorId
 * Retrieve detail of a specific sync error.
 */
export async function getSyncErrorDetailHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const { id, errorId } = req.params;
    const result = await SyncRunService.getSyncErrorDetail(
      organizationId,
      id,
      errorId
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

/**
 * POST /api/v1/integrations/:id/sync-errors/:errorId/retry
 * Retry a sync error with strict backend retryability verification.
 */
export async function retrySyncErrorHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Organization context is required"));
    }

    const userId = req.user?.userId;
    const { id, errorId } = req.params;
    const result = await SyncRunService.retrySyncError(
      organizationId,
      id,
      errorId,
      userId
    );

    return res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}


