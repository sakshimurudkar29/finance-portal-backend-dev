import {
  Request,
  Response,
  NextFunction,
} from "express";
import {
  getFrontendDashboards,
  getFrontendPermissions,
  getFrontendSidebar,
} from "../services/rbac/frontendPermission.service";

export async function getFrontendPermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getFrontendPermissions(
        req.user!.userId,
        req.user!.organizationId!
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

export async function getFrontendSidebarController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getFrontendSidebar(
        req.user!.userId,
        req.user!.organizationId!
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

export async function getFrontendDashboardsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getFrontendDashboards(
        req.user!.userId,
        req.user!.organizationId!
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
