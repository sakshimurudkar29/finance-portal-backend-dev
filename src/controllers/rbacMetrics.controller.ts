import asyncHandler from "../utils/asyncHandler";
import { AppError } from "../shared/error";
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
    if (!req.user?.organizationId) {
      throw AppError.badRequest(
        "Organization not found."
      );
    }
    if (
      req.params.organizationId !==
      req.user.organizationId
    ) {
      throw AppError.forbidden(
        "You do not have permission to view metrics for this organization."
      );
    }

    const metrics = await getOrganizationRoleMetrics(
      req.user.organizationId
    );

    res.status(200).json({
      success: true,
      data: metrics,
    });
  });