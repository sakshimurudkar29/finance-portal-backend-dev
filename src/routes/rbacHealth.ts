import { Router } from "express";
import { auditRbac } from "../services/rbac/rbacAudit.service";
import { requireAuth, requireRole } from "../middleware/auth";

export const rbacHealthRouter = Router();

/**
 * @openapi
 * /rbac/health:
 *   get:
 *     tags:
 *       - RBAC
 *     summary: Validate RBAC configuration health
 *     description: Checks permissions, roles and mappings consistency in the RBAC system.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: RBAC system is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 healthy:
 *                   type: boolean
 *                   example: true
 *                 missingPermissions:
 *                   type: array
 *                   items:
 *                     type: string
 *                   example: []
 *                 duplicatePermissions:
 *                   type: array
 *                   items:
 *                     type: string
 *                   example: []
 *                 missingRoles:
 *                   type: array
 *                   items:
 *                     type: string
 *                   example: []
 *                 invalidMappings:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       role:
 *                         type: string
 *                         example: SALES_HEAD
 *                       missingPermissions:
 *                         type: array
 *                         items:
 *                           type: string
 *                         example:
 *                           - leads.assign
 *                           - reports.export
 *       401:
 *         description: Unauthorized
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: UNAUTHORIZED
 *                 message:
 *                   type: string
 *                   example: Authentication required.
 *       403:
 *         description: Forbidden
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: INSUFFICIENT_ROLE
 *                 message:
 *                   type: string
 *                   example: You do not have the required role to perform this action.
 *       500:
 *         description: RBAC configuration issues detected
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 healthy:
 *                   type: boolean
 *                   example: false
 *                 missingPermissions:
 *                   type: array
 *                   items:
 *                     type: string
 *                 duplicatePermissions:
 *                   type: array
 *                   items:
 *                     type: string
 *                 missingRoles:
 *                   type: array
 *                   items:
 *                     type: string
 *                 invalidMappings:
 *                   type: array
 *                   items:
 *                     type: object
 */
rbacHealthRouter.get(
  "/health",
  requireAuth,
  requireRole(["ADMIN", "CEO"]),
  async (_req, res, next) => {
    try {
      const result = await auditRbac();

      return res.status(result.healthy ? 200 : 500).json(result);
    } catch (error) {
      next(error);
    }
  }
);