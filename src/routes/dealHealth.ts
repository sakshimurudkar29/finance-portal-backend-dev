import { Router, Request, Response, NextFunction } from "express";
import { AppError } from "../shared/error";
import { CentralizedPermissionService } from "../services/permission/centralizedPermission.service";
import { DealHealthService } from "../services/dealHealth/dealHealth.service";
import {
  queryRisksSchema,
  recalculateHealthSchema,
  resolveRiskSchema,
  updateDetectorConfigSchema,
} from "../validators/dealHealth.validator";

export const dealHealthRouter = Router();

/**
 * Middleware: Verify user has manager or admin permission to manage risks / configs
 */
function requireRiskManager(req: Request, _res: Response, next: NextFunction) {
  if (!req.user || !CentralizedPermissionService.canManageDealRisk(req.user)) {
    return next(AppError.forbidden("You do not have permission to manage deal risks or detector configuration"));
  }
  return next();
}

// ============================================================================
// DETECTOR CONFIGURATION ENDPOINTS (Defined before /:id parameter routes)
// ============================================================================

/**
 * @openapi
 * /api/deals/risk-detectors/config:
 *   get:
 *     tags: [Deal Health & Risk]
 *     summary: Get all risk detector configurations for the organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of detector configurations
 *       401:
 *         description: Unauthorized
 */
dealHealthRouter.get(
  "/risk-detectors/config",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const configs = await DealHealthService.getDetectorConfigs(organizationId);
      return res.status(200).json(configs);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/risk-detectors/config/{detector}:
 *   put:
 *     tags: [Deal Health & Risk]
 *     summary: Update risk detector configuration (Admin/Manager only, audited)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: detector
 *         required: true
 *         schema:
 *           type: string
 *           example: INACTIVITY
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               isEnabled:
 *                 type: boolean
 *               severity:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH, CRITICAL]
 *               parameters:
 *                 type: object
 *     responses:
 *       200:
 *         description: Detector configuration updated
 *       400:
 *         description: Invalid detector name or input
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Manager or Admin role required
 */
dealHealthRouter.put(
  "/risk-detectors/config/:detector",
  requireRiskManager,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const input = updateDetectorConfigSchema.parse(req.body);
      const updated = await DealHealthService.updateDetectorConfig(
        organizationId,
        req.params.detector,
        input,
        req.user!.userId
      );
      return res.status(200).json(updated);
    } catch (err) {
      return next(err);
    }
  }
);

// ============================================================================
// GLOBAL RISK QUERY ENDPOINTS (Defined before /:id routes)
// ============================================================================

/**
 * @openapi
 * /api/deals/risks/all:
 *   get:
 *     tags: [Deal Health & Risk]
 *     summary: Query deal risks across the organization with filtering and pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: dealId
 *         schema:
 *           type: string
 *       - in: query
 *         name: riskType
 *         schema:
 *           type: string
 *       - in: query
 *         name: severity
 *         schema:
 *           type: string
 *           enum: [LOW, MEDIUM, HIGH, CRITICAL]
 *       - in: query
 *         name: isActive
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *       - in: query
 *         name: from
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: to
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: Paginated list of deal risks with structured evidence
 *       401:
 *         description: Unauthorized
 */
dealHealthRouter.get(
  "/risks/all",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const query = queryRisksSchema.parse(req.query);
      const result = await DealHealthService.listDealRisks(organizationId, query);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/risks/{riskId}:
 *   get:
 *     tags: [Deal Health & Risk]
 *     summary: Get single risk details with structured evidence
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: riskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Risk details with structured evidence
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Risk not found
 */
dealHealthRouter.get(
  "/risks/:riskId",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const risk = await DealHealthService.getRiskById(organizationId, req.params.riskId);
      return res.status(200).json(risk);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/risks/{riskId}/resolve:
 *   patch:
 *     tags: [Deal Health & Risk]
 *     summary: Resolve a detected deal risk (Admin/Manager only, audited)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: riskId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               resolutionNotes:
 *                 type: string
 *                 example: Customer clarified budget timeline and confirmed executive alignment.
 *     responses:
 *       200:
 *         description: Risk resolved and health score updated
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Manager or Admin role required
 *       404:
 *         description: Risk not found
 */
dealHealthRouter.patch(
  "/risks/:riskId/resolve",
  requireRiskManager,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const input = resolveRiskSchema.parse(req.body);
      const resolved = await DealHealthService.resolveRisk(
        organizationId,
        req.params.riskId,
        req.user!.userId,
        input.resolutionNotes
      );
      return res.status(200).json(resolved);
    } catch (err) {
      return next(err);
    }
  }
);

// ============================================================================
// DEAL-SPECIFIC HEALTH & RISK ENDPOINTS (/:id parameter routes)
// ============================================================================

/**
 * @openapi
 * /api/deals/{id}/health:
 *   get:
 *     tags: [Deal Health & Risk]
 *     summary: Get deal health score, status, factor breakdown, and active risks
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Deal health score, 6-factor breakdown, and active risks
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Deal not found
 */
dealHealthRouter.get(
  "/:id/health",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const health = await DealHealthService.getDealHealth(organizationId, req.params.id);
      return res.status(200).json(health);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/health/recalculate:
 *   post:
 *     tags: [Deal Health & Risk]
 *     summary: Force recalculation of deal health score and risk detection
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               asOfDate:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Recalculated health and detected risks
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Deal not found
 */
dealHealthRouter.post(
  "/:id/health/recalculate",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const input = recalculateHealthSchema.parse(req.body || {});
      const asOfDate = input.asOfDate ? new Date(input.asOfDate) : new Date();
      const result = await DealHealthService.recalculateDealHealth(
        organizationId,
        req.params.id,
        req.user!.userId,
        asOfDate
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/risks:
 *   get:
 *     tags: [Deal Health & Risk]
 *     summary: List risks for a specific deal with structured evidence
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: severity
 *         schema:
 *           type: string
 *           enum: [LOW, MEDIUM, HIGH, CRITICAL]
 *       - in: query
 *         name: riskType
 *         schema:
 *           type: string
 *       - in: query
 *         name: isActive
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *     responses:
 *       200:
 *         description: List of risks for the specified deal
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Deal not found
 */
dealHealthRouter.get(
  "/:id/risks",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      // Verify deal exists and belongs to the organization
      await DealHealthService.fetchDealDataForAnalysis(organizationId, req.params.id);

      const query = queryRisksSchema.parse({
        ...req.query,
        dealId: req.params.id,
      });
      const result = await DealHealthService.listDealRisks(organizationId, query);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

