import { Router, Request, Response, NextFunction } from "express";
import { DealWinProbabilityService } from "../services/dealWinProbability/dealWinProbability.service";

export const dealWinProbabilityRouter = Router();

/**
 * @openapi
 * /api/deals/{id}/win-probability:
 *   get:
 *     tags: [Deal Win Probability]
 *     summary: Get deal win probability, confidence, model version, and historical feature evidence
 *     description: Computes reproducible win probability based on actual historical deal outcomes in the organization and persists an immutable prediction snapshot.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Deal ID
 *       - in: query
 *         name: asOfDate
 *         required: false
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional reference date for evaluation
 *     responses:
 *       200:
 *         description: Win probability prediction details and snapshot ID
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 dealId:
 *                   type: string
 *                 probability:
 *                   type: number
 *                   example: 73.5
 *                   description: Win probability percentage (0-100%)
 *                 confidence:
 *                   type: number
 *                   example: 0.85
 *                   description: Prediction confidence score (0.0-1.0)
 *                 predictedOutcome:
 *                   type: string
 *                   enum: [WON, LOST]
 *                 modelVersion:
 *                   type: string
 *                   example: "1.0.0"
 *                 evidenceTimestamp:
 *                   type: string
 *                   format: date-time
 *                 predictionTimestamp:
 *                   type: string
 *                   format: date-time
 *                 features:
 *                   type: object
 *                 factorBreakdown:
 *                   type: object
 *                 snapshotId:
 *                   type: string
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Deal not found
 */
dealWinProbabilityRouter.get(
  "/:id/win-probability",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const asOfDate = req.query.asOfDate ? new Date(req.query.asOfDate as string) : new Date();
      const result = await DealWinProbabilityService.getDealWinProbability(
        organizationId,
        req.params.id,
        asOfDate
      );

      const isPrivileged = ["ADMIN", "DEVELOPER"].includes(req.user?.role || "");
      const explicitTechnical = req.query.includeTechnical === "true";
      const customerViewRequested = req.query.view === "customer";
      const includeTechnical = explicitTechnical || (isPrivileged && !customerViewRequested);

      const customerFacingResult = DealWinProbabilityService.sanitizeWinProbabilityResponse(
        result,
        includeTechnical
      );

      return res.status(200).json(customerFacingResult);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/win-probability/snapshots:
 *   get:
 *     tags: [Deal Win Probability]
 *     summary: Get historical win probability prediction snapshots for a deal
 *     description: Returns immutable historical prediction records preserving probability, confidence, model version, prediction timestamp, and evidence timestamp.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Deal ID
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Maximum snapshots to return
 *     responses:
 *       200:
 *         description: Chronological list of prediction snapshots
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 dealId:
 *                   type: string
 *                 count:
 *                   type: integer
 *                 snapshots:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       dealId:
 *                         type: string
 *                       probability:
 *                         type: number
 *                       confidence:
 *                         type: number
 *                       modelVersion:
 *                         type: string
 *                       predictionTimestamp:
 *                         type: string
 *                         format: date-time
 *                       evidenceTimestamp:
 *                         type: string
 *                         format: date-time
 *                       features:
 *                         type: object
 *                       metadata:
 *                         type: object
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Deal not found
 */
dealWinProbabilityRouter.get(
  "/:id/win-probability/snapshots",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const result = await DealWinProbabilityService.getDealSnapshots(
        organizationId,
        req.params.id,
        limit
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

