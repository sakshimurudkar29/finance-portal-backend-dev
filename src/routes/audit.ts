import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import {
  getAuditLogController,
  getAuditLogsController,
} from "../controllers/audit.controller";

export const auditRouter =
  Router();

auditRouter.use(
  requireAuth
);

/**
 * @openapi
 * /audit:
 *   get:
 *     tags:
 *       - Audit Logs
 *     summary: Get audit logs
 *     description: Returns paginated audit logs for the authenticated organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         required: false
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 100
 *     responses:
 *       200:
 *         description: Audit logs fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 logs:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       action:
 *                         type: string
 *                       metadata:
 *                         type: object
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       user:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           email:
 *                             type: string
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     total:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing audit.view permission
 */
auditRouter.get(
  "/",
  requirePermission(
    "audit.view"
  ),
  getAuditLogsController
);

/**
 * @openapi
 * /audit/{auditLogId}:
 *   get:
 *     tags:
 *       - Audit Logs
 *     summary: Get audit log by id
 *     description: Returns a single audit log entry.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: auditLogId
 *         required: true
 *         schema:
 *           type: string
 *         example: cmrm7p3ob0000abcd1234efgh
 *     responses:
 *       200:
 *         description: Audit log fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 id:
 *                   type: string
 *                 action:
 *                   type: string
 *                 metadata:
 *                   type: object
 *                 createdAt:
 *                   type: string
 *                   format: date-time
 *                 user:
 *                   type: object
 *                   nullable: true
 *                   properties:
 *                     id:
 *                       type: string
 *                     name:
 *                       type: string
 *                     email:
 *                       type: string
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Missing audit.view permission
 *       404:
 *         description: Audit log not found
 */
auditRouter.get(
  "/:auditLogId",
  requirePermission(
    "audit.view"
  ),
  getAuditLogController
);