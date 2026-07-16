import { Request, Response, NextFunction } from "express";
import {
  assignPermissions,
  createRole,
  deleteRole,
  getRoleById,
  getRolePermissions,
  getRoles,
  removePermissions,
  updateRole,
} from "../services/rbac/role.service";
import {
  assignPermissionSchema,
  createRoleSchema,
  removePermissionSchema,
  roleIdParamSchema,
  updateRoleSchema,
} from "../validators/role.validator";

export async function createRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const body =
      createRoleSchema.parse(
        req.body
      );

    const role =
      await createRole(
        body.name,
        body.description
      );

    return res
      .status(201)
      .json(role);
  } catch (error) {
    next(error);
  }
}

export async function updateRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const body =
      updateRoleSchema.parse(
        req.body
      );

    const role =
      await updateRole(
        roleId,
        body
      );

    return res.json(
      role
    );
  } catch (error) {
    next(error);
  }
}

export async function deleteRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const role =
      await deleteRole(
        roleId
      );

    return res.json(
      role
    );
  } catch (error) {
    next(error);
  }
}

export async function getRolesController(
  _req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const roles =
      await getRoles();

    return res.json(
      roles
    );
  } catch (error) {
    next(error);
  }
}

export async function getRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const role =
      await getRoleById(
        roleId
      );

    return res.json(
      role
    );
  } catch (error) {
    next(error);
  }
}

export async function assignPermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const body =
      assignPermissionSchema.parse(
        req.body
      );

    const role =
      await assignPermissions(
        roleId,
        body.permissions
      );

    return res.json(
      role
    );
  } catch (error) {
    next(error);
  }
}

export async function removePermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const body =
      removePermissionSchema.parse(
        req.body
      );

    const role =
      await removePermissions(
        roleId,
        body.permissions
      );

    return res.json(
      role
    );
  } catch (error) {
    next(error);
  }
}

export async function getRolePermissionsController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const permissions =
      await getRolePermissions(
        roleId
      );

    return res.json(
      permissions
    );
  } catch (error) {
    next(error);
  }
}