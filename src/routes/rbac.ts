import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import {
  getModulesController,
  getMyPermissionsController,
  getRoleDetailsController,
  getRoleMatrixController,
  getUserPermissionsController,
  getVisibleModulesController,
} from "../controllers/rbac.controller";

export const rbacRouter = Router();

rbacRouter.use(requireAuth);

/**
 * @openapi
 * /rbac/me:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Get authenticated user RBAC profile
 *     description: Returns current user's role, organization and permission map.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: RBAC profile fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 userId:
 *                   type: string
 *                   example: cmr0j43hh000ao9whctxygu6u
 *                 organizationId:
 *                   type: string
 *                   example: ORG-94478
 *                 organization:
 *                   type: string
 *                   example: Zyoris Technologies
 *                 role:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     name:
 *                       type: string
 *                       example: CEO
 *                     description:
 *                       type: string
 *                 permissions:
 *                   type: object
 *                   additionalProperties:
 *                     type: boolean
 *                   example:
 *                     dashboard.view: true
 *                     crm.view: true
 *                     reports.view: true
 *       401:
 *         description: Authentication required
 */
rbacRouter.get(
  "/me",
  getMyPermissionsController
);

/**
 * @openapi
 * /rbac/modules:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Get available modules for authenticated user
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Modules fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: string
 *             example:
 *               - dashboard
 *               - crm
 *               - analytics
 *               - reports
 *               - finance
 *       401:
 *         description: Authentication required
 */
rbacRouter.get(
  "/modules",
  getModulesController
);

/**
 * @openapi
 * /rbac/visible-modules:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Get visible frontend modules for authenticated user
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Visible modules fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   module:
 *                     type: string
 *                   visible:
 *                     type: boolean
 *             example:
 *               - module: crm
 *                 visible: true
 *               - module: finance
 *                 visible: false
 *       401:
 *         description: Authentication required
 */
rbacRouter.get(
  "/visible-modules",
  getVisibleModulesController
);

/**
 * @openapi
 * /rbac/roles:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Get role permission matrix
 *     description: Returns all roles and associated permissions.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Role matrix fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *                   description:
 *                     type: string
 *                   permissions:
 *                     type: array
 *                     items:
 *                       type: string
 *             example:
 *               - id: role_ceo
 *                 name: CEO
 *                 permissions:
 *                   - dashboard.view
 *                   - reports.view
 *                   - analytics.view
 *       401:
 *         description: Authentication required
 *       403:
 *         description: Missing roles.view permission
 */
rbacRouter.get(
  "/roles",
  requirePermission("roles.view"),
  getRoleMatrixController
);

/**
 * @openapi
 * /rbac/roles/{roleId}:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Get role details
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: roleId
 *         required: true
 *         schema:
 *           type: string
 *         example: role_ceo
 *     responses:
 *       200:
 *         description: Role details fetched successfully
 *       401:
 *         description: Authentication required
 *       403:
 *         description: Missing roles.view permission
 *       404:
 *         description: Role not found
 */
rbacRouter.get(
  "/roles/:roleId",
  requirePermission("roles.view"),
  getRoleDetailsController
);

/**
 * @openapi
 * /rbac/users/permissions:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Get permissions of a user
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: userId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmr0j43hh000ao9whctxygu6u
 *     responses:
 *       200:
 *         description: User permission profile fetched successfully
 *       401:
 *         description: Authentication required
 *       403:
 *         description: Missing users.view permission
 *       404:
 *         description: User not found
 */
rbacRouter.get(
  "/users/permissions",
  requirePermission("users.view"),
  getUserPermissionsController
);