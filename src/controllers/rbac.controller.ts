import { Request, Response, NextFunction } from "express";
import {
  getModules,
  getRoleDetails,
  getRoleMatrix,
  getUserRbacProfile,
  getVisibleModules,
} from "../services/rbac/rbac.service";
import {
  roleIdParamSchema,
  userPermissionQuerySchema,
} from "../validators/rbac.validator";

export async function getMyPermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const profile = await getUserRbacProfile(
      // req.user!.userId
       req.user!.userId,
  req.user!.organizationId!
    );

    return res.json(profile);
  } catch (error) {
    return next(error);
  }
}

export async function getRoleMatrixController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result = await getRoleMatrix();

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getRoleDetailsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { roleId } =
      roleIdParamSchema.parse(
        req.params
      );

    const result =
      await getRoleDetails(
        roleId
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getUserPermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { userId } =
      userPermissionQuerySchema.parse(
        req.query
      );

    const result =
      await getUserRbacProfile(
        userId,
        req.user!.organizationId!
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getModulesController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getModules(
        req.user!.userId,
        req.user!.organizationId!
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getVisibleModulesController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getVisibleModules(
        req.user!.userId,
        req.user!.organizationId!
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}
