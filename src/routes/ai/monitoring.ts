import { Router } from "express";
import { monitoringService } from "../../services/ai/monitoring.service";

export const aiMonitoringRouter = Router();

/**
 * @swagger
 * /api/ai/monitoring/drift:
 *   get:
 *     tags: [AI Monitoring]
 *     summary: Compare AI quality across two time periods
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: query
 *         name: days
 *         schema: { type: integer, minimum: 1, maximum: 90, default: 7 }
 *         description: Length of each comparison period.
 *     responses:
 *       200:
 *         description: Persisted drift metric and current-versus-prior comparison.
 */
aiMonitoringRouter.get("/drift", async (req, res, next) => {
  try {
    const days = Number(req.query.days ?? 7);
    const metrics = await monitoringService.getDriftMetrics(req.user!.organizationId!, Number.isInteger(days) && days > 0 && days <= 90 ? days : 7);
    res.status(200).json(metrics);
  } catch (err) { next(err); }
});

/**
 * @swagger
 * /api/ai/monitoring/alerts:
 *   get:
 *     tags: [AI Monitoring]
 *     summary: List active AI quality alerts
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Unresolved organization-scoped quality alerts }
 */
aiMonitoringRouter.get("/alerts", async (req, res, next) => {
  try {
    const alerts = await monitoringService.getQualityAlerts(req.user!.organizationId!);
    res.status(200).json(alerts);
  } catch (err) { next(err); }
});
