import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import {
  getFrontendDashboardsController,
  getFrontendPermissionsController,
  getFrontendSidebarController,
} from "../controllers/frontendPermission.controller";

export const frontendPermissionRouter =
  Router();

frontendPermissionRouter.use(
  requireAuth
);

/**
 * @openapi
 * /frontend/permissions:
 *   get:
 *     tags:
 *       - Frontend Permissions
 *     summary: Get complete frontend permission payload
 *     description: Returns sidebar, dashboard and module visibility configuration for authenticated user.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Frontend permissions fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 sidebar:
 *                   type: array
 *                   items:
 *                     type: object
 *                 dashboards:
 *                   type: array
 *                   items:
 *                     type: object
 *                 modules:
 *                   type: array
 *                   items:
 *                     type: string
 *                 permissions:
 *                   type: array
 *                   items:
 *                     type: string
 *             example:
 *               sidebar:
 *                 - key: crm
 *                   visible: true
 *               dashboards:
 *                 - key: sales
 *                   visible: true
 *               modules:
 *                 - crm
 *                 - reports
 *                 - analytics
 *               permissions:
 *                 - dashboard.view
 *                 - crm.view
 *       401:
 *         description: Unauthorized
 */
frontendPermissionRouter.get(
  "/permissions",
  getFrontendPermissionsController
);

/**
 * @openapi
 * /frontend/sidebar:
 *   get:
 *     tags:
 *       - Frontend Permissions
 *     summary: Get sidebar permissions
 *     description: Returns sidebar items available for authenticated user.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Sidebar configuration fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   key:
 *                     type: string
 *                   label:
 *                     type: string
 *                   route:
 *                     type: string
 *                   visible:
 *                     type: boolean
 *             example:
 *               - key: crm
 *                 label: CRM
 *                 route: /crm
 *                 visible: true
 *               - key: reports
 *                 label: Reports
 *                 route: /reports
 *                 visible: false
 *       401:
 *         description: Unauthorized
 */
frontendPermissionRouter.get(
  "/sidebar",
  getFrontendSidebarController
);

/**
 * @openapi
 * /frontend/dashboards:
 *   get:
 *     tags:
 *       - Frontend Permissions
 *     summary: Get dashboard visibility configuration
 *     description: Returns dashboards available for authenticated user.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard permissions fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   key:
 *                     type: string
 *                   route:
 *                     type: string
 *                   visible:
 *                     type: boolean
 *             example:
 *               - key: ceo
 *                 route: /dashboard/ceo
 *                 visible: true
 *               - key: sales
 *                 route: /dashboard/sales
 *                 visible: false
 *       401:
 *         description: Unauthorized
 */
frontendPermissionRouter.get(
  "/dashboards",
  getFrontendDashboardsController
);
