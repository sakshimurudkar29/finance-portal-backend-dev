import { Router } from "express";
import {
  getRbacMetricsController,
  getRoleMetricsController,
  getPermissionMetricsController,
  getOrganizationRoleMetricsController,
} from "../controllers/rbacMetrics.controller";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/requirePermission";

const router = Router();

/**
 * @swagger
 * tags:
 *   - name: RBAC Metrics
 *     description: RBAC metrics, analytics and reporting APIs
 */

/**
 * @swagger
 * /rbac-metrics/metrics:
 *   get:
 *     tags:
 *       - RBAC Metrics
 *     summary: Get overall RBAC metrics
 *     description: Returns overall RBAC statistics including roles, permissions, assignments and organizations.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: RBAC metrics fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
router.get(
  "/metrics",
  requireAuth,
  requirePermission("analytics.view"),
  getRbacMetricsController
);

/**
 * @swagger
 * /rbac-metrics/metrics/roles:
 *   get:
 *     tags:
 *       - RBAC Metrics
 *     summary: Get role metrics
 *     description: Returns metrics for every role including assigned users and permissions.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Role metrics fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
router.get(
  "/metrics/roles",
  requireAuth,
  requirePermission("analytics.view"),
  getRoleMetricsController
);

/**
 * @swagger
 * /rbac-metrics/metrics/permissions:
 *   get:
 *     tags:
 *       - RBAC Metrics
 *     summary: Get permission metrics
 *     description: Returns permission usage metrics across all roles.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Permission metrics fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
router.get(
  "/metrics/permissions",
  requireAuth,
  requirePermission("analytics.view"),
  getPermissionMetricsController
);

/**
 * @swagger
 * /rbac-metrics/metrics/organizations/{organizationId}:
 *   get:
 *     tags:
 *       - RBAC Metrics
 *     summary: Get organization RBAC metrics
 *     description: Returns RBAC metrics for a specific organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: organizationId
 *         required: true
 *         description: Organization ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Organization metrics fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Organization not found
 */
router.get(
  "/metrics/organizations/:organizationId",
  requireAuth,
  requirePermission("analytics.view"),
  getOrganizationRoleMetricsController
);

export default router;