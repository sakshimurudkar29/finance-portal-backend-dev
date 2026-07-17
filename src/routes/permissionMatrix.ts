import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import {
  applyPermissionTemplateController,
  bulkAssignPermissionsController,
  bulkRemovePermissionsController,
  cloneRoleController,
  getPermissionMatrixController,
  getPermissionTemplatesController,
  getRolePermissionMatrixController,
  updateRolePermissionMatrixController,
} from "../controllers/permissionMatrix.controller";

export const permissionMatrixRouter =
  Router();

permissionMatrixRouter.use(
  requireAuth
);

/**
 * @openapi
 * /permission-matrix:
 *   get:
 *     tags: [Permission Matrix]
 *     summary: Get complete permission matrix
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Permission matrix fetched successfully
 */
permissionMatrixRouter.get(
  "/",
  requirePermission(
    "roles.view"
  ),
  getPermissionMatrixController
);

/**
 * @openapi
 * /permission-matrix/templates:
 *   get:
 *     tags: [Permission Matrix]
 *     summary: Get permission templates
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Permission templates fetched successfully
 */
permissionMatrixRouter.get(
  "/templates",
  requirePermission(
    "roles.view"
  ),
  getPermissionTemplatesController
);

/**
 * @openapi
 * /permission-matrix/{roleId}:
 *   get:
 *     tags: [Permission Matrix]
 *     summary: Get role permission matrix
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Role permission matrix fetched successfully
 */
permissionMatrixRouter.get(
  "/:roleId",
  requirePermission(
    "roles.view"
  ),
  getRolePermissionMatrixController
);

/**
 * @openapi
 * /permission-matrix/{roleId}:
 *   patch:
 *     tags: [Permission Matrix]
 *     summary: Update role permission matrix
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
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
 *     responses:
 *       200:
 *         description: Role permission matrix updated successfully
 */
permissionMatrixRouter.patch(
  "/:roleId",
  requirePermission(
    "roles.update"
  ),
  updateRolePermissionMatrixController
);

/**
 * @openapi
 * /permission-matrix/bulk-assign:
 *   post:
 *     tags: [Permission Matrix]
 *     summary: Bulk assign permissions to multiple roles
 *     description: Assign multiple permission keys to multiple roles in a single request.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - roleIds
 *               - permissionKeys
 *             properties:
 *               roleIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - e2133181-d617-4604-89e7-58d73bfd38f0
 *                   - 8bfabc92-7cfc-4635-86d7-9674fd09463b
 *               permissionKeys:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - leads.view
 *                   - leads.create
 *                   - contacts.view
 *                   - contacts.create
 *                   - deals.view
 *     responses:
 *       200:
 *         description: Permissions assigned successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 assigned:
 *                   type: integer
 *                   example: 10
 *       400:
 *         description: Validation failed
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Insufficient permissions
 */
permissionMatrixRouter.post(
  "/bulk-assign",
  requirePermission(
    "roles.update"
  ),
  bulkAssignPermissionsController
);

/**
 * @openapi
 * /permission-matrix/bulk-remove:
 *   post:
 *     tags: [Permission Matrix]
 *     summary: Bulk remove permissions from multiple roles
 *     description: Remove multiple permission keys from multiple roles in a single request.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - roleIds
 *               - permissionKeys
 *             properties:
 *               roleIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - e2133181-d617-4604-89e7-58d73bfd38f0
 *                   - 8bfabc92-7cfc-4635-86d7-9674fd09463b
 *               permissionKeys:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example:
 *                   - leads.view
 *                   - leads.create
 *                   - contacts.view
 *     responses:
 *       200:
 *         description: Permissions removed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *       400:
 *         description: Validation failed
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Insufficient permissions
 */
permissionMatrixRouter.post(
  "/bulk-remove",
  requirePermission(
    "roles.update"
  ),
  bulkRemovePermissionsController
);

/**
 * @openapi
 * /permission-matrix/clone-role:
 *   post:
 *     tags: [Permission Matrix]
 *     summary: Clone role
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - sourceRoleId
 *               - name
 *             properties:
 *               sourceRoleId:
 *                 type: string
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *     responses:
 *       200:
 *         description: Role cloned successfully
 */
permissionMatrixRouter.post(
  "/clone-role",
  requirePermission(
    "roles.create"
  ),
  cloneRoleController
);

/**
 * @openapi
 * /permission-matrix/template/apply:
 *   post:
 *     tags: [Permission Matrix]
 *     summary: Apply permission template
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - sourceRoleId
 *               - targetRoleId
 *             properties:
 *               sourceRoleId:
 *                 type: string
 *               targetRoleId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Permission template applied successfully
 */
permissionMatrixRouter.post(
  "/template/apply",
  requirePermission(
    "roles.update"
  ),
  applyPermissionTemplateController
);