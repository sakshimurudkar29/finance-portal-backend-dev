import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import {
  assignPermissionsController,
  createRoleController,
  deleteRoleController,
  getRoleController,
  getRolePermissionsController,
  getRolesController,
  removePermissionsController,
  updateRoleController,
} from "../controllers/role.controller";

export const roleRouter = Router();

roleRouter.use(requireAuth);

/**
 * @openapi
 * /roles:
 *   get:
 *     tags:
 *       - Roles
 *     summary: Get all roles
 *     description: Returns all roles with their assigned permissions.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Roles fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.view permission
 */
roleRouter.get(
  "/",
  requirePermission("roles.view"),
  getRolesController
);

/**
 * @openapi
 * /roles/{roleId}:
 *   get:
 *     tags:
 *       - Roles
 *     summary: Get role details
 *     description: Returns a single role and its permissions.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmf9xk3w50000s6j08z4d7f5l
 *     responses:
 *       200:
 *         description: Role fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.view permission
 *       404:
 *         description: Role not found
 */
roleRouter.get(
  "/:roleId",
  requirePermission("roles.view"),
  getRoleController
);

/**
 * @openapi
 * /roles:
 *   post:
 *     tags:
 *       - Roles
 *     summary: Create role
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *                 example: ACCOUNT_MANAGER
 *               description:
 *                 type: string
 *                 example: Account manager role
 *     responses:
 *       201:
 *         description: Role created successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.create permission
 *       409:
 *         description: Role already exists
 */
roleRouter.post(
  "/",
  requirePermission("roles.create"),
  createRoleController
);

/**
 * @openapi
 * /roles/{roleId}:
 *   patch:
 *     tags:
 *       - Roles
 *     summary: Update role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmf9xk3w50000s6j08z4d7f5l
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *                 example: ACCOUNT_MANAGER
 *               description:
 *                 type: string
 *                 example: Updated account manager role
 *     responses:
 *       200:
 *         description: Role updated successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.update permission
 *       404:
 *         description: Role not found
 */
roleRouter.patch(
  "/:roleId",
  requirePermission("roles.update"),
  updateRoleController
);

/**
 * @openapi
 * /roles/{roleId}:
 *   delete:
 *     tags:
 *       - Roles
 *     summary: Delete role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmf9xk3w50000s6j08z4d7f5l
 *     responses:
 *       200:
 *         description: Role deleted successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.delete permission
 *       404:
 *         description: Role not found
 */
roleRouter.delete(
  "/:roleId",
  requirePermission("roles.delete"),
  deleteRoleController
);

/**
 * @openapi
 * /roles/{roleId}/permissions:
 *   get:
 *     tags:
 *       - Roles
 *     summary: Get role permissions
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmf9xk3w50000s6j08z4d7f5l
 *     responses:
 *       200:
 *         description: Permissions fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.view permission
 *       404:
 *         description: Role not found
 */
roleRouter.get(
  "/:roleId/permissions",
  requirePermission("roles.view"),
  getRolePermissionsController
);

/**
 * @openapi
 * /roles/{roleId}/permissions:
 *   post:
 *     tags:
 *       - Roles
 *     summary: Assign permissions to role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmf9xk3w50000s6j08z4d7f5l
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - permissions
 *             properties:
 *               permissions:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - users.view
 *                   - users.update
 *                   - reports.view
 *     responses:
 *       200:
 *         description: Permissions assigned successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.update permission
 */
roleRouter.post(
  "/:roleId/permissions",
  requirePermission("roles.update"),
  assignPermissionsController
);

/**
 * @openapi
 * /roles/{roleId}/permissions:
 *   delete:
 *     tags:
 *       - Roles
 *     summary: Remove permissions from role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmf9xk3w50000s6j08z4d7f5l
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - permissions
 *             properties:
 *               permissions:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - users.update
 *                   - reports.export
 *     responses:
 *       200:
 *         description: Permissions removed successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing roles.update permission
 */
roleRouter.delete(
  "/:roleId/permissions",
  requirePermission("roles.update"),
  removePermissionsController
);