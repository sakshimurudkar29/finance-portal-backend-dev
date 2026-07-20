import { Router } from "express";
import {
  assignUserRoleController,
  changeUserRoleController,
  removeUserRoleController,
  getUserRolesController,
} from "../controllers/userRoleAssignment.controller";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/requirePermission";

const router = Router();

/**
 * @swagger
 * tags:
 *   - name: User Role Assignment
 *     description: User role assignment management APIs
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     AssignUserRoleRequest:
 *       type: object
 *       required:
 *         - userId
 *         - organizationId
 *         - roleId
 *       properties:
 *         userId:
 *           type: string
 *           example: "cm123456789"
 *         organizationId:
 *           type: string
 *           example: "cm987654321"
 *         roleId:
 *           type: string
 *           example: "cm111111111"
 *
 *     ChangeUserRoleRequest:
 *       type: object
 *       required:
 *         - userId
 *         - organizationId
 *         - roleId
 *       properties:
 *         userId:
 *           type: string
 *         organizationId:
 *           type: string
 *         roleId:
 *           type: string
 *
 *     RemoveUserRoleRequest:
 *       type: object
 *       required:
 *         - userId
 *         - organizationId
 *       properties:
 *         userId:
 *           type: string
 *         organizationId:
 *           type: string
 */

/**
 * @swagger
 * /user-role-assignment/assign-role:
 *   post:
 *     tags:
 *       - User Role Assignment
 *     summary: Assign a role to a user
 *     description: Assigns a role to a user within an organization.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AssignUserRoleRequest'
 *     responses:
 *       200:
 *         description: Role assigned successfully
 *       400:
 *         description: Invalid request
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: User, role or organization not found
 */
router.post(
  "/assign-role",
  requireAuth,
requirePermission("roles.update"),
  assignUserRoleController
);

/**
 * @swagger
 * /user-role-assignment/change-role:
 *   patch:
 *     tags:
 *       - User Role Assignment
 *     summary: Change user role
 *     description: Changes an existing role assignment.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/ChangeUserRoleRequest'
 *     responses:
 *       200:
 *         description: Role updated successfully
 *       400:
 *         description: Invalid request
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: User or role not found
 */
router.patch(
  "/change-role",
  requireAuth,
  requirePermission("roles.update"),
  changeUserRoleController
);

/**
 * @swagger
 * /user-role-assignment/remove-role:
 *   delete:
 *     tags:
 *       - User Role Assignment
 *     summary: Remove user role
 *     description: Removes the active role assignment from a user.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RemoveUserRoleRequest'
 *     responses:
 *       200:
 *         description: Role removed successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: User not found
 */
router.delete(
  "/remove-role",
  requireAuth,
  requirePermission("roles.delete"),
  removeUserRoleController
);

/**
 * @swagger
 * /user-role-assignment/{userId}/roles:
 *   get:
 *     tags:
 *       - User Role Assignment
 *     summary: Get roles assigned to a user
 *     description: Returns the active role assignment for the specified user.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: User roles fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: User not found
 */
router.get(
  "/:userId/roles",
  requireAuth,
  requirePermission("roles.view"),
  getUserRolesController
);

export default router;