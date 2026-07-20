import asyncHandler from "../utils/asyncHandler";
import {
  getRbacMetrics,
  getRoleMetrics,
  getPermissionMetrics,
  getOrganizationRoleMetrics,
} from "../services/rbac/rbacMetrics.service";

export const getRbacMetricsController = asyncHandler(
  async (_req, res) => {
    const metrics = await getRbacMetrics();

    res.status(200).json({
      success: true,
      data: metrics,
    });
  }
);

export const getRoleMetricsController = asyncHandler(
  async (_req, res) => {
    const metrics = await getRoleMetrics();

    res.status(200).json({
      success: true,
      data: metrics,
    });
  }
);

export const getPermissionMetricsController = asyncHandler(
  async (_req, res) => {
    const metrics = await getPermissionMetrics();

    res.status(200).json({
      success: true,
      data: metrics,
    });
  }
);

export const getOrganizationRoleMetricsController =
  asyncHandler(async (req, res) => {
    const metrics = await getOrganizationRoleMetrics(
      req.params.organizationId
    );

    res.status(200).json({
      success: true,
      data: metrics,
    });
  });