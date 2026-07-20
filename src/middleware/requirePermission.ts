import { Request, Response, NextFunction } from "express";
import {
  hasPermission,
  hasAnyPermission,
  hasAllPermissions,
} from "../services/rbac/requirePermission.service";

export const requirePermission =
  (permission: string) =>
  async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const userId = req.user?.userId;
      const organizationId =
        req.user?.organizationId;

      if (!userId || !organizationId) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const allowed = await hasPermission(
        userId,
        organizationId,
        permission
      );

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "Permission denied",
          requiredPermission: permission,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };

export const requireAnyPermission =
  (permissions: string[]) =>
  async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const userId = req.user?.userId;
      const organizationId =
        req.user?.organizationId;

      if (!userId || !organizationId) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const allowed =
        await hasAnyPermission(
          userId,
          organizationId,
          permissions
        );

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "Permission denied",
          requiredPermissions: permissions,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };

export const requireAllPermissions =
  (permissions: string[]) =>
  async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const userId = req.user?.userId;
      const organizationId =
        req.user?.organizationId;

      if (!userId || !organizationId) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      const allowed =
        await hasAllPermissions(
          userId,
          organizationId,
          permissions
        );

      if (!allowed) {
        return res.status(403).json({
          success: false,
          message: "Permission denied",
          requiredPermissions: permissions,
        });
      }

      next();
    } catch (error) {
      next(error);
    }
  };