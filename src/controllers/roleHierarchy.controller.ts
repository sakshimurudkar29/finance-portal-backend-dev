import asyncHandler from "../utils/asyncHandler";
import {
  getRolesOverview,
  getRoleOverview,
  getRoleUsers,
  getRoleStatistics,
} from "../services/rbac/roleHierarchy.service";

export const getRolesOverviewController = asyncHandler(
  async (req, res) => {
    const roles = await getRolesOverview();

    res.status(200).json({
      success: true,
      data: roles,
    });
  }
);

export const getRoleOverviewController = asyncHandler(
  async (req, res) => {
    const role = await getRoleOverview(req.params.roleId);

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
    const users = await getRoleUsers(req.params.roleId);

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
    const statistics = await getRoleStatistics();

    res.status(200).json({
      success: true,
      data: statistics,
    });
  }
);