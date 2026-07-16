import {
  NextFunction,
  Request,
  Response,
} from "express";
import {
  getAuditLogById,
  getAuditLogs,
} from "../services/rbac/auditLog.service";
import {
  auditLogIdSchema,
  getAuditLogsSchema,
} from "../validators/audit.validator";

export async function getAuditLogsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        message: "Organization not found",
      });
    }

    const {
      page,
      limit,
    } = getAuditLogsSchema.parse(
      req.query
    );

    const result =
      await getAuditLogs(
        req.user.organizationId,
        page,
        limit
      );

    return res.json(
      result
    );
  } catch (
    error
  ) {
    next(
      error
    );
  }
}

export async function getAuditLogController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        message: "Organization not found",
      });
    }

    const {
      auditLogId,
    } = auditLogIdSchema.parse(
      req.params
    );

    const result =
      await getAuditLogById(
        auditLogId,
        req.user.organizationId
      );

    return res.json(
      result
    );
  } catch (
    error
  ) {
    next(
      error
    );
  }
}