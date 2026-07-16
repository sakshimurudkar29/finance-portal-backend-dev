import { NextFunction, Request, Response } from "express";
import { AppError } from "../shared/error";
import {
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
} from "../services/rbac/permission.service";

export function requirePermission(
  permission: string
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ) => {
    try {
      if (!req.user?.userId) {
        return next(
          AppError.unauthorized(
            "Authentication required."
          )
        );
      }

      const allowed = await hasPermission(
        req.user.userId,
        permission
      );

      if (!allowed) {
        return next(
          AppError.forbidden(
            "Insufficient permissions."
          )
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function requireAnyPermission(
  permissions: string[]
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ) => {
    try {
      if (!req.user?.userId) {
        return next(
          AppError.unauthorized(
            "Authentication required."
          )
        );
      }

      const allowed =
        await hasAnyPermission(
          req.user.userId,
          permissions
        );

      if (!allowed) {
        return next(
          AppError.forbidden(
            "Insufficient permissions."
          )
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export function requireAllPermissions(
  permissions: string[]
) {
  return async (
    req: Request,
    _res: Response,
    next: NextFunction
  ) => {
    try {
      if (!req.user?.userId) {
        return next(
          AppError.unauthorized(
            "Authentication required."
          )
        );
      }

      const allowed =
        await hasAllPermissions(
          req.user.userId,
          permissions
        );

      if (!allowed) {
        return next(
          AppError.forbidden(
            "Insufficient permissions."
          )
        );
      }

      return next();
    } catch (error) {
      return next(error);
    }
  };
}