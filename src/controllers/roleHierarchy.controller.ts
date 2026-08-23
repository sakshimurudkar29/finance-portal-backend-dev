import asyncHandler from "../utils/asyncHandler";
import {
  getRolesOverview,
  getRoleOverview,
  getRoleUsers,
  getRoleStatistics,
} from "../services/rbac/roleHierarchy.service";

export const getRolesOverviewController = asyncHandler(
  async (req, res) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const roles = await getRolesOverview(
      req.user.organizationId
    );

    res.status(200).json({
      success: true,
      data: roles,
    });
  }
);

export const getRoleOverviewController = asyncHandler(
  async (req, res) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const role = await getRoleOverview(
      req.params.roleId,
      req.user.organizationId
    );

    if (!role) {
      return res.status(404).json({
        success: false,
        message: "Role not found",
      });
    }

    res.status(200).json({
      success: true,
      data: role,
    });
  }
);

export const getRoleUsersController = asyncHandler(
  async (req, res) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const users = await getRoleUsers(
      req.params.roleId,
      req.user.organizationId
    );

    if (!users) {
      return res.status(404).json({
        success: false,
        message: "Role not found",
      });
    }

    res.status(200).json({
      success: true,
      data: users,
    });
  }
);

export const getRoleStatisticsController = asyncHandler(
  async (req, res) => {
    if (!req.user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization not found",
      });
    }

    const statistics = await getRoleStatistics(
      req.user.organizationId
    );

    res.status(200).json({
      success: true,
      data: statistics,
    });
  }
);
