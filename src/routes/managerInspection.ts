import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { ManagerInspectionService } from "../services/managerInspection/managerInspection.service";
import { DealSummaryService } from "../services/managerInspection/dealSummary.service";
import { NbaEngineService } from "../services/managerInspection/nbaEngine.service";
import { EnterpriseOpportunityService } from "../services/enterpriseOpportunity/enterpriseOpportunity.service";
import { AppError } from "../shared/error";

export const managerInspectionRouter = Router();

const nbaDecisionSchema = z.object({
  action: z.enum(["ACCEPT", "REJECT"]),
  notes: z.string().optional(),
  payloadOverride: z.record(z.any()).optional(),
});

const sharedOwnerSchema = z.object({
  userId: z.string().min(1),
  role: z.string().optional(),
  splitPercentage: z.number().min(0).max(100),
});

/**
 * @openapi
 * /api/deals/manager-inspection:
 *   get:
 *     tags: [Manager Inspection & NBA]
 *     summary: Get risk/health-prioritized manager inspection queue
 *     description: Returns a sorted queue of opportunities prioritized by risk severity, days slipped, stalled velocity, and proximity to close date.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: pipelineId
 *         schema: { type: string }
 *       - in: query
 *         name: stage
 *         schema: { type: string }
 *       - in: query
 *         name: ownerId
 *         schema: { type: string }
 *       - in: query
 *         name: minScore
 *         schema: { type: number }
 *       - in: query
 *         name: maxScore
 *         schema: { type: number }
 *       - in: query
 *         name: riskSeverity
 *         schema: { type: string, enum: [LOW, MEDIUM, HIGH] }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50 }
 *     responses:
 *       200:
 *         description: Prioritized inspection queue and portfolio metrics
 *       401:
 *         description: Unauthorized
 */
managerInspectionRouter.get(
  "/manager-inspection",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const filters = {
        pipelineId: req.query.pipelineId as string | undefined,
        stage: req.query.stage as string | undefined,
        ownerId: req.query.ownerId as string | undefined,
        minScore: req.query.minScore ? parseFloat(req.query.minScore as string) : undefined,
        maxScore: req.query.maxScore ? parseFloat(req.query.maxScore as string) : undefined,
        riskSeverity: req.query.riskSeverity as string | undefined,
        limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 50,
      };

      const result = await ManagerInspectionService.getManagerInspectionQueue(
        organizationId,
        filters
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/pipeline-summary:
 *   get:
 *     tags: [Manager Inspection & NBA]
 *     summary: Get automated executive pipeline summary
 *     description: Returns aggregated portfolio statistics, opportunity type breakdown, risk drivers, and executive narrative with timestamps.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Executive pipeline summary with timestamps
 *       401:
 *         description: Unauthorized
 */
managerInspectionRouter.get(
  "/pipeline-summary",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await DealSummaryService.generatePipelineSummary(organizationId);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/manager-summary:
 *   get:
 *     tags: [Manager Inspection & NBA]
 *     summary: Get executive deal summary and Next Best Actions
 *     description: Returns timestamped deal summary narrative, key signals, active risks, and actionable NBA proposals.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Deal manager summary and generated NBA proposals
 *       404:
 *         description: Deal not found
 */
managerInspectionRouter.get(
  "/:id/manager-summary",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const dealId = req.params.id;

      const result = await DealSummaryService.generateDealSummary(dealId, organizationId);
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/nba-proposals/{id}/decision:
 *   post:
 *     tags: [Manager Inspection & NBA]
 *     summary: Accept or reject a Next Best Action proposal
 *     description: Idempotently accepts or rejects an NBA proposal with duplicate-execution protection.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [action]
 *             properties:
 *               action: { type: string, enum: [ACCEPT, REJECT] }
 *               notes: { type: string }
 *     responses:
 *       200:
 *         description: Proposal decided successfully
 *       400:
 *         description: Proposal already decided
 *       409:
 *         description: Duplicate execution conflict
 */
managerInspectionRouter.post(
  "/nba-proposals/:id/decision",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const userId = req.user!.userId;
      const proposalId = req.params.id;

      const input = nbaDecisionSchema.parse(req.body);
      const result = await NbaEngineService.decideProposal(
        proposalId,
        organizationId,
        userId,
        input
      );

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/shared-owners:
 *   get:
 *     tags: [Enterprise Opportunities]
 *     summary: List shared owners for a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: List of shared owners
 */
managerInspectionRouter.get(
  "/:id/shared-owners",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const dealId = req.params.id;

      const sharedOwners = await EnterpriseOpportunityService.getSharedOwners(
        dealId,
        organizationId
      );
      return res.status(200).json({ dealId, sharedOwners });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/shared-owners:
 *   post:
 *     tags: [Enterprise Opportunities]
 *     summary: Add or update a shared owner on a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [userId, splitPercentage]
 *             properties:
 *               userId: { type: string }
 *               role: { type: string, default: CO_OWNER }
 *               splitPercentage: { type: number, minimum: 0, maximum: 100 }
 *     responses:
 *       200:
 *         description: Shared owner added or updated
 *       400:
 *         description: Split exceeds 100% or invalid user
 */
managerInspectionRouter.post(
  "/:id/shared-owners",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const dealId = req.params.id;

      const input = sharedOwnerSchema.parse(req.body);
      const result = await EnterpriseOpportunityService.addSharedOwner(
        dealId,
        organizationId,
        input
      );

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/shared-owners/{sharedOwnerId}:
 *   delete:
 *     tags: [Enterprise Opportunities]
 *     summary: Remove a shared owner from a deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *       - in: path
 *         name: sharedOwnerId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Shared owner removed
 *       404:
 *         description: Not found
 */
managerInspectionRouter.delete(
  "/:id/shared-owners/:sharedOwnerId",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const { id: dealId, sharedOwnerId } = req.params;

      const result = await EnterpriseOpportunityService.removeSharedOwner(
        dealId,
        organizationId,
        sharedOwnerId
      );

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

