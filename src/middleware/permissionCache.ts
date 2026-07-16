import { Request, Response, NextFunction } from "express";
import { getPermissionMap } from "../services/rbac/permission.service";

declare global {
  namespace Express {
    interface Request {
      permissions?: Record<string, boolean>;
    }
  }
}

export async function permissionCache(
  req: Request,
  _res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.userId) {
      return next();
    }

    req.permissions = await getPermissionMap(
      req.user.userId
    );

    return next();
  } catch (error) {
    return next(error);
  }
}