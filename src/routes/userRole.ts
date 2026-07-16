import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import {
  assignUserRoleController,
  getUserRoleController,
  getUsersByRoleController,
} from "../controllers/userRole.controller";

export const userRoleRouter =
  Router();

userRoleRouter.use(
  requireAuth
);

/**
 * @openapi
 * /user-roles/{userId}:
 *   get:
 *     tags:
 *       - User Roles
 *     summary: Get user role details
 *     description: Returns role information assigned to a user.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmr0j43hh000ao9whctxygu6u
 *     responses:
 *       200:
 *         description: User role fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 userId:
 *                   type: string
 *                 role:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     name:
 *                       type: string
 *                     description:
 *                       type: string
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing users.view permission
 *       404:
 *         description: User not found
 */
userRoleRouter.get(
  "/:userId",
  requirePermission(
    "users.view"
  ),
  getUserRoleController
);

/**
 * @openapi
 * /user-roles/{userId}:
 *   patch:
 *     tags:
 *       - User Roles
 *     summary: Assign role to user
 *     description: Updates user role and organization membership role.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmr0j43hh000ao9whctxygu6u
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - roleId
 *             properties:
 *               roleId:
 *                 type: string
 *                 example: role_sales_head
 *     responses:
 *       200:
 *         description: User role updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing users.update permission
 *       404:
 *         description: User or role not found
 */
userRoleRouter.patch(
  "/:userId",
  requirePermission(
    "users.update"
  ),
  assignUserRoleController
);

/**
 * @openapi
 * /user-roles/role/{roleId}:
 *   get:
 *     tags:
 *       - User Roles
 *     summary: Get users by role
 *     description: Returns all users assigned to a specific role.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: role_sales_head
 *     responses:
 *       200:
 *         description: Users fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing users.view permission
 */
userRoleRouter.get(
  "/role/:roleId",
  requirePermission(
    "users.view"
  ),
  getUsersByRoleController
);