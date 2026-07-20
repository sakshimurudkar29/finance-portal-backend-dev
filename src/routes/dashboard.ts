import { Router } from "express";
import { prisma } from "../lib/prisma";
import {
  buildRevenueForecast,
  computeDemandTrends,
  computeConversionScores,
  computeRevenueDrivers,
} from "../services/analyticsService";
import { requireAuth, requireOrganization, requireRole } from "../middleware/auth";
import { fetchOvernightDashboardContext, fetchMetricComparisons } from "../services/dashboardDataService";
import { generateMorningBriefing } from "../services/ai/dashboardBriefingService";
import { generateDashboardAnomalies } from "../services/ai/dashboardAnomalyService";

export const dashboardRouter = Router();

/**
 * @openapi
 * /dashboard/ceo:
 *   get:
 *     tags: [Dashboard]
 *     summary: CEO dashboard view
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CEO dashboard data
 *       403:
 *         description: Insufficient role
 */
dashboardRouter.get(
  "/ceo",
  requireRole(["CEO", "ADMIN"]),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const [revenue, deals, marketing, expenses, inventory] = await Promise.all([
        prisma.revenue.findMany({ where: { organizationId }, orderBy: { date: "asc" } }),
        prisma.deal.findMany({ where: { organizationId } }),
        prisma.marketingSpend.findMany({ where: { organizationId } }),
        prisma.expense.findMany({ where: { organizationId } }),
        prisma.inventory.findMany({ where: { organizationId } }),
      ]);

      const forecast = buildRevenueForecast(revenue, 90);
      const demand = computeDemandTrends(inventory, revenue);
      const drivers = computeRevenueDrivers(revenue, marketing, expenses);

      return res.json({
        revenueForecast: forecast,
        riskIndicators: {
          demandTrend: demand.demandTrend,
          marginPct: drivers.totals.marginPct,
        },
        kpis: {
          totalRevenue: drivers.totals.totalRevenue,
          margin: drivers.totals.margin,
          marketingRoi: drivers.totals.marketingRoi,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/cfo:
 *   get:
 *     tags: [Dashboard]
 *     summary: CFO dashboard view
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CFO dashboard data
 *       403:
 *         description: Insufficient role
 */
dashboardRouter.get(
  "/cfo",
  requireRole(["CFO", "ADMIN"]),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const [revenue, marketing, expenses] = await Promise.all([
        prisma.revenue.findMany({ where: { organizationId } }),
        prisma.marketingSpend.findMany({ where: { organizationId } }),
        prisma.expense.findMany({ where: { organizationId } }),
      ]);
      const drivers = computeRevenueDrivers(revenue, marketing, expenses);

      return res.json({
        marginTrends: {
          margin: drivers.totals.margin,
          marginPct: drivers.totals.marginPct,
        },
        expensesSummary: {
          totalExpenses: drivers.totals.totalExpenses,
        },
        marketingPerformance: drivers.channels,
        approvalWorkflows: {
          pendingApprovals: 0,
        },
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/sales:
 *   get:
 *     tags: [Dashboard]
 *     summary: Sales head dashboard view
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Sales dashboard data
 *       403:
 *         description: Insufficient role
 */
dashboardRouter.get(
  "/sales",
  requireRole(["SALES_HEAD", "ADMIN"]),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const deals = await prisma.deal.findMany({ where: { organizationId } });
      const scores = computeConversionScores(deals);
      const avgScore =
        scores.length === 0
          ? 0
          : scores.reduce((s, d) => s + d.conversionProbability, 0) / scores.length;

      return res.json({
        pipelineQualityScore: avgScore,
        conversionScores: scores,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/operations:
 *   get:
 *     tags: [Dashboard]
 *     summary: Operations head dashboard view
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Operations dashboard data
 *       403:
 *         description: Insufficient role
 */
dashboardRouter.get(
  "/operations",
  requireRole(["OPERATIONS_HEAD", "ADMIN"]),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const [inventory, revenue] = await Promise.all([
        prisma.inventory.findMany({ where: { organizationId } }),
        prisma.revenue.findMany({ where: { organizationId } }),
      ]);
      const demand = computeDemandTrends(inventory, revenue);

      return res.json({
        demandForecast: demand.demandTrend,
        inventoryRiskAlerts: demand.inventoryRisk.filter((i) => i.risk !== "LOW"),
        optimizationSuggestions: [],
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/briefing:
 *   get:
 *     tags: [Dashboard]
 *     summary: AI morning briefing summary tailored by role
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Morning executive briefing data
 */
dashboardRouter.get(
  "/briefing",
  requireAuth,
  requireOrganization,
  async (req, res, next) => {
    try {
      const context = await fetchOvernightDashboardContext(req.user!);
      const briefing = await generateMorningBriefing(context);
      return res.json(briefing);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/anomalies:
 *   get:
 *     tags: [Dashboard]
 *     summary: Proactive anomaly cards for current organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Anomaly alert cards
 */
dashboardRouter.get(
  "/anomalies",
  requireAuth,
  requireOrganization,
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const role = req.user!.role;
      const comparisons = await fetchMetricComparisons(organizationId, role);
      const anomalies = await generateDashboardAnomalies(comparisons, role);
      return res.json(anomalies);
    } catch (err) {
      return next(err);
    }
  }
);

