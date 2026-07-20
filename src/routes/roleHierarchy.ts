import { Router } from "express";
import {
  getRolesOverviewController,
  getRoleOverviewController,
  getRoleUsersController,
  getRoleStatisticsController,
} from "../controllers/roleHierarchy.controller";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/requirePermission";

const router = Router();

/**
 * @swagger
 * tags:
 *   - name: Role Overview
 *     description: Role overview, users and permission analytics APIs
 */

/**
 * @swagger
 * /role-overview/roles:
 *   get:
 *     tags:
 *       - Role Overview
 *     summary: Get all roles overview
 *     description: Returns all roles with permission count and assigned user count.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Roles fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
router.get(
  "/roles",
  requireAuth,
  requirePermission("roles.view"),
  getRolesOverviewController
);

/**
 * @swagger
 * /role-overview/roles/statistics:
 *   get:
 *     tags:
 *       - Role Overview
 *     summary: Get role statistics
 *     description: Returns statistics for every role.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Role statistics fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
router.get(
  "/roles/statistics",
  requireAuth,
  requirePermission("roles.view"),
  getRoleStatisticsController
);

/**
 * @swagger
 * /role-overview/roles/{roleId}:
 *   get:
 *     tags:
 *       - Role Overview
 *     summary: Get role overview
 *     description: Returns complete details of a role including permissions and assigned users.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         description: Role Id
 *     responses:
 *       200:
 *         description: Role fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Role not found
 */
router.get(
  "/roles/:roleId",
  requireAuth,
  requirePermission("roles.view"),
  getRoleOverviewController
);

/**
 * @swagger
 * /role-overview/roles/{roleId}/users:
 *   get:
 *     tags:
 *       - Role Overview
 *     summary: Get users assigned to a role
 *     description: Returns all active users assigned to the specified role.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         description: Role Id
 *     responses:
 *       200:
 *         description: Users fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Role not found
 */
router.get(
  "/roles/:roleId/users",
  requireAuth,
  requirePermission("roles.view"),
  getRoleUsersController
);

export default router;