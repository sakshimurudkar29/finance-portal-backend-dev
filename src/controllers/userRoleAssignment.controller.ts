import { Request, Response } from "express";
import asyncHandler from "../utils/asyncHandler";
import {
  assignUserRole,
  changeUserRole,
  removeUserRole,
  getUserRoles,
} from "../services/rbac/userRoleAssignment.service";

export const assignUserRoleController = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const { userId, roleId } = req.body;

    const membership = await assignUserRole(
      userId,
      req.user.organizationId,
      roleId
    );

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "Organization membership not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Role assigned successfully",
      data: membership,
    });
  }
);

export const changeUserRoleController = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const { userId, roleId } = req.body;

    const membership = await changeUserRole(
      userId,
      req.user.organizationId,
      roleId
    );

    if (!membership) {
      return res.status(404).json({
        success: false,
        message: "Organization membership not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Role changed successfully",
      data: membership,
    });
  }
);

export const removeUserRoleController = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const { userId } = req.body;

    const result = await removeUserRole(
      userId,
      req.user.organizationId
    );

    if (!result) {
      return res.status(404).json({
        success: false,
        message: "Organization membership not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Role removed successfully",
      data: result,
    });
  }
);

export const getUserRolesController = asyncHandler(
  async (req: Request, res: Response) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const { userId } = req.params;

    const roles = await getUserRoles(
      userId,
      req.user.organizationId
    );

    return res.status(200).json({
      success: true,
      count: roles.length,
      data: roles,
    });
  }
);
