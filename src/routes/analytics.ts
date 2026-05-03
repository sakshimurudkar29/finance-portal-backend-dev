import { Router } from "express";
import { prisma } from "../lib/prisma";
import {
  buildRevenueForecast,
  computeDemandTrends,
  computeConversionScores,
  computeRevenueDrivers,
  clusterSegments,
} from "../services/analyticsService";

export const analyticsRouter = Router();

/**
 * @openapi
 * /analytics/revenue/forecast:
 *   get:
 *     tags: [Analytics]
 *     summary: Revenue forecast for the next 90 days
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Forecast points
 */
analyticsRouter.get("/revenue/forecast", async (req, res) => {
  const organizationId = req.user!.organizationId!;
  const revenue = await prisma.revenue.findMany({
    where: { organizationId },
    orderBy: { date: "asc" },
  });
  const forecast = buildRevenueForecast(revenue, 90);
  res.json(forecast);
});

/**
 * @openapi
 * /analytics/demand/trends:
 *   get:
 *     tags: [Analytics]
 *     summary: Demand and inventory trend analysis
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Demand trend output
 */
analyticsRouter.get("/demand/trends", async (req, res) => {
  const organizationId = req.user!.organizationId!;
  const inventory = await prisma.inventory.findMany({ where: { organizationId } });
  const revenue = await prisma.revenue.findMany({ where: { organizationId } });
  const trends = computeDemandTrends(inventory, revenue);
  res.json(trends);
});

/**
 * @openapi
 * /analytics/segments:
 *   get:
 *     tags: [Analytics]
 *     summary: Segment clustering output
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Segment list
 */
analyticsRouter.get("/segments", async (req, res) => {
  const organizationId = req.user!.organizationId!;
  const revenue = await prisma.revenue.findMany({ where: { organizationId } });
  const segments = clusterSegments(revenue);
  res.json(segments);
});

/**
 * @openapi
 * /analytics/conversion/scores:
 *   get:
 *     tags: [Analytics]
 *     summary: Conversion probability scores for deals
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Conversion scores
 */
analyticsRouter.get("/conversion/scores", async (req, res) => {
  const organizationId = req.user!.organizationId!;
  const deals = await prisma.deal.findMany({ where: { organizationId } });
  const scores = computeConversionScores(deals);
  res.json(scores);
});

/**
 * @openapi
 * /analytics/revenue/drivers:
 *   get:
 *     tags: [Analytics]
 *     summary: Revenue driver and ROI analysis
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Revenue driver output
 */
analyticsRouter.get("/revenue/drivers", async (req, res) => {
  const organizationId = req.user!.organizationId!;
  const [revenue, marketing, expenses] = await Promise.all([
    prisma.revenue.findMany({ where: { organizationId } }),
    prisma.marketingSpend.findMany({ where: { organizationId } }),
    prisma.expense.findMany({ where: { organizationId } }),
  ]);
  const drivers = computeRevenueDrivers(revenue, marketing, expenses);
  res.json(drivers);
});

