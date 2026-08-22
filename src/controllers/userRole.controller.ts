import {
  NextFunction,
  Request,
  Response,
} from "express";
import {
  assignRoleToUser,
  getUserRole,
  getUsersByRole,
} from "../services/rbac/userRole.service";
import { AppError } from "../shared/error";
import { z } from "zod";

const assignRoleSchema =
  z.object({
    roleId:
      z.string(),
  });

const userIdParamSchema =
  z.object({
    userId:
      z.string(),
  });

const roleIdParamSchema =
  z.object({
    roleId:
      z.string(),
  });

export async function assignUserRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.organizationId) {
      return next(
        AppError.badRequest(
          "Organization not found."
        )
      );
    }

    const {
      userId,
    } =
      userIdParamSchema.parse(
        req.params
      );

    const body =
      assignRoleSchema.parse(
        req.body
      );

    const result =
      await assignRoleToUser(
        userId,
        body.roleId,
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

export async function getUserRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.organizationId) {
      return next(
        AppError.badRequest(
          "Organization not found."
        )
      );
    }

    const {
      userId,
    } =
      userIdParamSchema.parse(
        req.params
      );

    const result =
      await getUserRole(
        userId,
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

export async function getUsersByRoleController(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    if (!req.user?.organizationId) {
      return next(
        AppError.badRequest(
          "Organization not found."
        )
      );
    }

    const {
      roleId,
    } =
      roleIdParamSchema.parse(
        req.params
      );

    const result =
      await getUsersByRole(
        roleId,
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
