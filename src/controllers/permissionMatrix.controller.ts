import { Request, Response, NextFunction } from "express";
import {
  bulkAssignPermissions,
  bulkRemovePermissions,
} from "../services/rbac/bulkPermission.service";
import {
  getPermissionMatrix,
  getRolePermissionMatrix,
  updateRolePermissionMatrix,
} from "../services/rbac/permissionMatrix.service";
import { cloneRole } from "../services/rbac/roleClone.service";
import {
  applyPermissionTemplate,
  getPermissionTemplates,
} from "../services/rbac/permissionTemplate.service";
import {
  bulkPermissionSchema,
  cloneRoleSchema,
  permissionTemplateSchema,
  roleIdParamSchema,
  updatePermissionMatrixSchema,
} from "../validators/permissionMatrix.validator";

export async function getPermissionMatrixController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getPermissionMatrix();

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getRolePermissionMatrixController(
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
      await getRolePermissionMatrix(
        roleId
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function updateRolePermissionMatrixController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { roleId } =
      roleIdParamSchema.parse(
        req.params
      );

    const body =
      updatePermissionMatrixSchema.parse(
        req.body
      );

    const result =
      await updateRolePermissionMatrix(
        roleId,
        body.permissions
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function bulkAssignPermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body =
      bulkPermissionSchema.parse(
        req.body
      );

    const result =
      await bulkAssignPermissions(
        body.roleIds,
        body.permissionKeys
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function bulkRemovePermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body =
      bulkPermissionSchema.parse(
        req.body
      );

    const result =
      await bulkRemovePermissions(
        body.roleIds,
        body.permissionKeys
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function cloneRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body =
      cloneRoleSchema.parse(
        req.body
      );

    const result =
      await cloneRole(
        body.sourceRoleId,
        body.name,
        body.description
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function getPermissionTemplatesController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const result =
      await getPermissionTemplates();

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}

export async function applyPermissionTemplateController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body =
      permissionTemplateSchema.parse(
        req.body
      );

    const result =
      await applyPermissionTemplate(
        body.sourceRoleId,
        body.targetRoleId
      );

    return res.json(result);
  } catch (error) {
    return next(error);
  }
}