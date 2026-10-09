import { Router, Request, Response, NextFunction } from "express";
import { DealForecastService } from "../services/dealForecast/dealForecast.service";

export const dealForecastRouter = Router();

/**
 * @openapi
 * /api/deals/forecast:
 *   get:
 *     tags: [Deal Forecasting]
 *     summary: Get current organization forecast rollups with multi-currency conversion
 *     description: Returns commit, best case, and pipeline forecast rollups reconciling against underlying deals with frozen exchange rates.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: reportingCurrency
 *         schema:
 *           type: string
 *           default: USD
 *         description: Target currency for forecast reporting
 *       - in: query
 *         name: asOfDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional reference evaluation date
 *     responses:
 *       200:
 *         description: Forecast rollups and currency conversion snapshot
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 organizationId:
 *                   type: string
 *                 reportingCurrency:
 *                   type: string
 *                   example: USD
 *                 asOfDate:
 *                   type: string
 *                   format: date-time
 *                 commit:
 *                   type: object
 *                   properties:
 *                     dealCount: { type: integer }
 *                     totalAmount: { type: number }
 *                     convertedAmount: { type: number }
 *                     dealIds: { type: array, items: { type: string } }
 *                 bestCase:
 *                   type: object
 *                 pipeline:
 *                   type: object
 *                 totalDealsCount:
 *                   type: integer
 *                 totalConvertedAmount:
 *                   type: number
 *                 exchangeRates:
 *                   type: object
 *                 ratesTimestamp:
 *                   type: string
 *                   format: date-time
 *                 rulesVersion:
 *                   type: string
 *                 snapshotId:
 *                   type: string
 *       401:
 *         description: Unauthorized
 */
dealForecastRouter.get(
  "/forecast",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const reportingCurrency = req.query.reportingCurrency as string | undefined;
      const asOfDate = req.query.asOfDate ? new Date(req.query.asOfDate as string) : new Date();

      const result = await DealForecastService.calculateOrganizationForecast(organizationId, {
        reportingCurrency,
        asOfDate,
      });

      const includeTechnical = req.query.includeTechnical === "true";
      const customerFacingResult = DealForecastService.sanitizeOrganizationForecast(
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
 * /api/deals/forecast/snapshots:
 *   get:
 *     tags: [Deal Forecasting]
 *     summary: Get historical forecast snapshots
 *     description: Returns immutable historical forecast snapshots with preserved exchange rates and converted amounts.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *         description: Maximum snapshots to return
 *     responses:
 *       200:
 *         description: List of historical forecast snapshots
 *       401:
 *         description: Unauthorized
 */
dealForecastRouter.get(
  "/forecast/snapshots",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;

      const snapshots = await DealForecastService.getForecastSnapshots(organizationId, limit);
      return res.status(200).json({
        organizationId,
        count: snapshots.length,
        snapshots,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/deals/{id}/forecast:
 *   get:
 *     tags: [Deal Forecasting]
 *     summary: Get selected deal forecast details, aging, stage velocity, and slippage
 *     description: Returns a deal's assigned forecast category, aging metrics, stage velocity dwell times, expected-close slippage, and converted amounts.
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
 *         name: reportingCurrency
 *         schema:
 *           type: string
 *           default: USD
 *         description: Target currency for conversion
 *       - in: query
 *         name: asOfDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Optional reference evaluation date
 *     responses:
 *       200:
 *         description: Deal forecast details, aging, velocity, and slippage
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Deal not found
 */
dealForecastRouter.get(
  "/:id/forecast",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const reportingCurrency = req.query.reportingCurrency as string | undefined;
      const asOfDate = req.query.asOfDate ? new Date(req.query.asOfDate as string) : new Date();

      const result = await DealForecastService.getDealForecastDetail(organizationId, req.params.id, {
        reportingCurrency,
        asOfDate,
      });

      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

