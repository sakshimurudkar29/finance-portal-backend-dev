<<<<<<< HEAD
import { Router } from "express";
import { prisma } from "../lib/prisma";
import {
  buildRevenueForecast,
  computeDemandTrends,
  computeConversionScores,
  computeRevenueDrivers,
} from "../services/analyticsService";
import { requireAuth, requireOrganization, requireRole } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { fetchOvernightDashboardContext, fetchMetricComparisons, fetchWeeklyBriefingKpis } from "../services/dashboardDataService";
import { generateMorningBriefing, generateWeeklyBriefing } from "../services/ai/dashboardBriefingService";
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/ceo",
  requirePermission("dashboard.view"),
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/cfo",
  requirePermission("dashboard.view"),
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/sales",
  requirePermission("dashboard.view"),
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/operations",
  requirePermission("dashboard.view"),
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
 *     summary: AI morning briefing summary tailored by role, or a 7-day weekly rollup
 *     description: |
 *       By default returns the daily AI morning briefing (unchanged, backward compatible).
 *       Pass `?weekly=true` to get a 7-day weekly rollup instead, which includes an
 *       additional `kpis` object with deterministic (non-AI) numeric metrics:
 *       new leads, leads assigned, deals created/won/lost, revenue generated,
 *       follow-ups completed/pending, and per-user team performance.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: weekly
 *         schema:
 *           type: string
 *           enum: ["true"]
 *         description: If "true", returns the 7-day weekly briefing with KPIs instead of the daily briefing
 *     responses:
 *       200:
 *         description: Morning briefing (default), or weekly briefing + kpis if weekly=true
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 summary:
 *                   type: string
 *                 keyAchievements:
 *                   type: array
 *                   items:
 *                     type: string
 *                 criticalRisks:
 *                   type: array
 *                   items:
 *                     type: string
 *                 strategicPriorities:
 *                   type: array
 *                   items:
 *                     type: string
 *                 kpis:
 *                   type: object
 *                   description: Only present when weekly=true
 *                   properties:
 *                     period:
 *                       type: object
 *                       properties:
 *                         from:
 *                           type: string
 *                         to:
 *                           type: string
 *                         days:
 *                           type: number
 *                     newLeads:
 *                       type: number
 *                     leadsAssigned:
 *                       type: number
 *                     dealsCreated:
 *                       type: number
 *                     dealsWon:
 *                       type: number
 *                     dealsLost:
 *                       type: number
 *                     revenueGenerated:
 *                       type: number
 *                     followUpsCompleted:
 *                       type: number
 *                     pendingFollowUps:
 *                       type: number
 *                     teamPerformance:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           userId:
 *                             type: string
 *                           name:
 *                             type: string
 *                           dealsWon:
 *                             type: number
 *                           leadsAssigned:
 *                             type: number
 */
dashboardRouter.get(
  "/briefing",
  requireAuth,
  requireOrganization,
  async (req, res, next) => {
    try {
      const isWeekly = req.query.weekly === "true";
      const context = await fetchOvernightDashboardContext(req.user!, isWeekly ? 7 : 1);

      if (isWeekly) {
        const organizationId = req.user!.organizationId!;
        const [briefing, kpis] = await Promise.all([
          generateWeeklyBriefing(context),
          fetchWeeklyBriefingKpis(organizationId, 7),
        ]);
        // `kpis` is a separate, additive object so future metrics can be
        // added there without changing the shape of the narrative fields
        // or breaking existing consumers of the daily (non-weekly) response.
        return res.json({ ...briefing, kpis });
      }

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

/**
 * @openapi
 * /dashboard/layouts:
 *   post:
 *     tags: [Dashboard]
 *     summary: Save dashboard layout
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - layout
 *             properties:
 *               name:
 *                 type: string
 *               layout:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     widgetId:
 *                       type: string
 *                     x:
 *                       type: integer
 *                     y:
 *                       type: integer
 *                     w:
 *                       type: integer
 *                     h:
 *                       type: integer
 *     responses:
 *       200:
 *         description: Dashboard layout saved
 */
dashboardRouter.post(
  "/layouts",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;

      const { name, layout } = req.body;

      if (!name || !layout) {
        return res.status(400).json({
          message: "name and layout are required",
        });
      }

      if (!Array.isArray(layout)) {
        return res.status(400).json({
          message: "layout must be an array",
        });
      }

      const dashboardLayout = await prisma.dashboardLayout.create({
        data: {
          name,
          layout,
          userId,
          organizationId,
          isDefault: false,
        },
      });

      return res.status(201).json(dashboardLayout);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get saved dashboard layouts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *     responses:
 *       200:
 *         description: Dashboard layouts
 */
dashboardRouter.get(
  "/layouts",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;

      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 10);

      const dashboardLayouts = await prisma.dashboardLayout.findMany({
        where: {
          userId,
          organizationId,
          isDefault: false,
        },
        orderBy: {
          updatedAt: "desc",
        },
        skip: (page - 1) * limit,
        take: limit,
      });

      return res.json(dashboardLayouts);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts/{id}:
 *   patch:
 *     tags: [Dashboard]
 *     summary: Update a dashboard layout
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               layout:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Dashboard layout updated
 *       404:
 *         description: Dashboard layout not found
 */
dashboardRouter.patch(
  "/layouts/:id",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;
      const { id } = req.params;
      const { name, layout } = req.body;

      const existingLayout = await prisma.dashboardLayout.findFirst({
        where: {
          id,
          userId,
          organizationId,
          isDefault: false,
        },
      });

      if (!existingLayout) {
        return res.status(404).json({
          message: "Dashboard layout not found",
        });
      }

      const dashboardLayout = await prisma.dashboardLayout.update({
        where: {
          id,
        },
        data: {
          ...(name !== undefined && { name }),
          ...(layout !== undefined && { layout }),
        },
      });

      return res.json({ layout });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts/{id}:
 *   delete:
 *     tags: [Dashboard]
 *     summary: Delete a dashboard layout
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
 *         description: Dashboard layout deleted
 *       404:
 *         description: Dashboard layout not found
 */
dashboardRouter.delete(
  "/layouts/:id",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;
      const { id } = req.params;

      const existingLayout = await prisma.dashboardLayout.findFirst({
        where: {
          id,
          userId,
          organizationId,
          isDefault: false,
        },
      });

      if (!existingLayout) {
        return res.status(404).json({
          message: "Dashboard layout not found",
        });
      }

      await prisma.dashboardLayout.delete({
        where: {
          id,
        },
      });

      return res.json({
        message: "Dashboard layout deleted successfully",
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts/default:
 *   post:
 *     tags: [Dashboard]
 *     summary: Create or update organization default dashboard layout
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - layout
 *             properties:
 *               layout:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Default dashboard layout saved
 *       403:
 *         description: Insufficient role
 */
dashboardRouter.post(
  "/layouts/default",
  requireRole(["ADMIN"]),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const { layout } = req.body;

      if (!Array.isArray(layout)) {
        return res.status(400).json({
          message: "layout must be an array",
        });
      }

      const existingLayout = await prisma.dashboardLayout.findFirst({
        where: {
          organizationId,
          isDefault: true,
        },
      });

      let dashboardLayout;

      if (existingLayout) {
        dashboardLayout = await prisma.dashboardLayout.update({
          where: {
            id: existingLayout.id,
          },
          data: {
            layout,
          },
        });
      } else {
        dashboardLayout = await prisma.dashboardLayout.create({
          data: {
            name: "Organization Default",
            layout,
            organizationId,
            userId: null,
            isDefault: true,
          },
        });
      }

      return res.json(dashboardLayout);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/widgets/catalog:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get available dashboard widgets
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Widget catalog
 */
dashboardRouter.get(
  "/widgets/catalog",
  async (req, res, next) => {
    try {
      return res.json([
        {
          module: "Sales",
          widgets: [
            {
              id: "pipeline",
              title: "Pipeline",
              minW: 2,
              minH: 2,
            },
            {
              id: "conversion-rate",
              title: "Conversion Rate",
              minW: 2,
              minH: 2,
            },
          ],
        },
        {
          module: "Finance",
          widgets: [
            {
              id: "cash-flow",
              title: "Cash Flow",
              minW: 2,
              minH: 2,
            },
            {
              id: "revenue",
              title: "Revenue",
              minW: 2,
              minH: 2,
            },
          ],
        },
        {
          module: "Operations",
          widgets: [
            {
              id: "inventory-risk",
              title: "Inventory Risk",
              minW: 2,
              minH: 2,
            },
          ],
        },
        {
          module: "HR",
          widgets: [
            {
              id: "attendance",
              title: "Attendance",
              minW: 2,
              minH: 2,
            },
          ],
        },
      ]);
    } catch (err) {
      return next(err);
    }
  }
);
/**
 * @openapi
 * /dashboard/stats:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get high-level dashboard summary stats (leads, deal value, revenue, overdue tasks, emails sent, calls today)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard stats cards data
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 leadsCount:
 *                   type: number
 *                 totalDealValue:
 *                   type: number
 *                 revenue:
 *                   type: number
 *                 overdueTasks:
 *                   type: number
 *                 emailsSent:
 *                   type: number
 *                 callsToday:
 *                   type: number
 *       400:
 *         description: Organization missing
 */
dashboardRouter.get(
  "/stats",
  requireAuth,
  requireOrganization,
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const [
        leadsCount,
        dealValueAgg,
        revenueAgg,
        overdueTasks,
        emailsSent,
        callsToday,
      ] = await Promise.all([
        prisma.lead.count({ where: { organizationId } }),
        prisma.deal.aggregate({
          where: { organizationId },
          _sum: { amount: true },
        }),
        prisma.revenue.aggregate({
          where: { organizationId },
          _sum: { amount: true },
        }),
        prisma.task.count({
          where: {
            organizationId,
            status: { not: "DONE" },
            dueDate: { lt: todayStart },
          },
        }),
        prisma.email.count({ where: { organizationId } }),
        prisma.call.count({
          where: { organizationId, createdAt: { gte: todayStart } },
        }),
      ]);

      return res.json({
        leadsCount,
        totalDealValue: dealValueAgg._sum.amount ?? 0,
        revenue: revenueAgg._sum.amount ?? 0,
        overdueTasks,
        emailsSent,
        callsToday,
      });
    } catch (err) {
      return next(err);
    }
  }
);
=======
import { Router } from "express";
import { prisma } from "../lib/prisma";
import {
  buildRevenueForecast,
  computeDemandTrends,
  computeConversionScores,
  computeRevenueDrivers,
} from "../services/analyticsService";
import { requireAuth, requireOrganization, requireRole } from "../middleware/auth";
import { requirePermission } from "../middleware/permission";
import { fetchOvernightDashboardContext, fetchMetricComparisons, fetchWeeklyBriefingKpis } from "../services/dashboardDataService";
import { generateMorningBriefing, generateWeeklyBriefing } from "../services/ai/dashboardBriefingService";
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/ceo",
  requirePermission("dashboard.view"),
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/cfo",
  requirePermission("dashboard.view"),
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/sales",
  requirePermission("dashboard.view"),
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
 *         description: Missing dashboard.view permission
 */
dashboardRouter.get(
  "/operations",
  requirePermission("dashboard.view"),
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
 *     summary: AI morning briefing summary tailored by role, or a 7-day weekly rollup
 *     description: |
 *       By default returns the daily AI morning briefing (unchanged, backward compatible).
 *       Pass `?weekly=true` to get a 7-day weekly rollup instead, which includes an
 *       additional `kpis` object with deterministic (non-AI) numeric metrics:
 *       new leads, leads assigned, deals created/won/lost, revenue generated,
 *       follow-ups completed/pending, and per-user team performance.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: weekly
 *         schema:
 *           type: string
 *           enum: ["true"]
 *         description: If "true", returns the 7-day weekly briefing with KPIs instead of the daily briefing
 *     responses:
 *       200:
 *         description: Morning briefing (default), or weekly briefing + kpis if weekly=true
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 summary:
 *                   type: string
 *                 keyAchievements:
 *                   type: array
 *                   items:
 *                     type: string
 *                 criticalRisks:
 *                   type: array
 *                   items:
 *                     type: string
 *                 strategicPriorities:
 *                   type: array
 *                   items:
 *                     type: string
 *                 kpis:
 *                   type: object
 *                   description: Only present when weekly=true
 *                   properties:
 *                     period:
 *                       type: object
 *                       properties:
 *                         from:
 *                           type: string
 *                         to:
 *                           type: string
 *                         days:
 *                           type: number
 *                     newLeads:
 *                       type: number
 *                     leadsAssigned:
 *                       type: number
 *                     dealsCreated:
 *                       type: number
 *                     dealsWon:
 *                       type: number
 *                     dealsLost:
 *                       type: number
 *                     revenueGenerated:
 *                       type: number
 *                     followUpsCompleted:
 *                       type: number
 *                     pendingFollowUps:
 *                       type: number
 *                     teamPerformance:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           userId:
 *                             type: string
 *                           name:
 *                             type: string
 *                           dealsWon:
 *                             type: number
 *                           leadsAssigned:
 *                             type: number
 */
dashboardRouter.get(
  "/briefing",
  requireAuth,
  requireOrganization,
  async (req, res, next) => {
    try {
      const isWeekly = req.query.weekly === "true";
      const context = await fetchOvernightDashboardContext(req.user!, isWeekly ? 7 : 1);

      if (isWeekly) {
        const organizationId = req.user!.organizationId!;
        const [briefing, kpis] = await Promise.all([
          generateWeeklyBriefing(context),
          fetchWeeklyBriefingKpis(organizationId, 7),
        ]);
        // `kpis` is a separate, additive object so future metrics can be
        // added there without changing the shape of the narrative fields
        // or breaking existing consumers of the daily (non-weekly) response.
        return res.json({ ...briefing, kpis });
      }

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

/**
 * @openapi
 * /dashboard/layouts:
 *   post:
 *     tags: [Dashboard]
 *     summary: Save dashboard layout
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - layout
 *             properties:
 *               name:
 *                 type: string
 *               layout:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     widgetId:
 *                       type: string
 *                     x:
 *                       type: integer
 *                     y:
 *                       type: integer
 *                     w:
 *                       type: integer
 *                     h:
 *                       type: integer
 *     responses:
 *       200:
 *         description: Dashboard layout saved
 */
dashboardRouter.post(
  "/layouts",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;

      const { name, layout } = req.body;

      if (!name || !layout) {
        return res.status(400).json({
          message: "name and layout are required",
        });
      }

      if (!Array.isArray(layout)) {
        return res.status(400).json({
          message: "layout must be an array",
        });
      }

      const dashboardLayout = await prisma.dashboardLayout.create({
        data: {
          name,
          layout,
          userId,
          organizationId,
          isDefault: false,
        },
      });

      return res.status(201).json(dashboardLayout);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get saved dashboard layouts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 10
 *     responses:
 *       200:
 *         description: Dashboard layouts
 */
dashboardRouter.get(
  "/layouts",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;

      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 10);

      const dashboardLayouts = await prisma.dashboardLayout.findMany({
        where: {
          userId,
          organizationId,
          isDefault: false,
        },
        orderBy: {
          updatedAt: "desc",
        },
        skip: (page - 1) * limit,
        take: limit,
      });

      return res.json(dashboardLayouts);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts/{id}:
 *   patch:
 *     tags: [Dashboard]
 *     summary: Update a dashboard layout
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               layout:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Dashboard layout updated
 *       404:
 *         description: Dashboard layout not found
 */
dashboardRouter.patch(
  "/layouts/:id",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;
      const { id } = req.params;
      const { name, layout } = req.body;

      const existingLayout = await prisma.dashboardLayout.findFirst({
        where: {
          id,
          userId,
          organizationId,
          isDefault: false,
        },
      });

      if (!existingLayout) {
        return res.status(404).json({
          message: "Dashboard layout not found",
        });
      }

      const dashboardLayout = await prisma.dashboardLayout.update({
        where: {
          id,
        },
        data: {
          ...(name !== undefined && { name }),
          ...(layout !== undefined && { layout }),
        },
      });

      return res.json({ layout });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts/{id}:
 *   delete:
 *     tags: [Dashboard]
 *     summary: Delete a dashboard layout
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
 *         description: Dashboard layout deleted
 *       404:
 *         description: Dashboard layout not found
 */
dashboardRouter.delete(
  "/layouts/:id",
  async (req, res, next) => {
    try {
      const userId = req.user!.userId;
      const organizationId = req.user!.organizationId!;
      const { id } = req.params;

      const existingLayout = await prisma.dashboardLayout.findFirst({
        where: {
          id,
          userId,
          organizationId,
          isDefault: false,
        },
      });

      if (!existingLayout) {
        return res.status(404).json({
          message: "Dashboard layout not found",
        });
      }

      await prisma.dashboardLayout.delete({
        where: {
          id,
        },
      });

      return res.json({
        message: "Dashboard layout deleted successfully",
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/layouts/default:
 *   post:
 *     tags: [Dashboard]
 *     summary: Create or update organization default dashboard layout
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - layout
 *             properties:
 *               layout:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Default dashboard layout saved
 *       403:
 *         description: Insufficient role
 */
dashboardRouter.post(
  "/layouts/default",
  requireRole(["ADMIN"]),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const { layout } = req.body;

      if (!Array.isArray(layout)) {
        return res.status(400).json({
          message: "layout must be an array",
        });
      }

      const existingLayout = await prisma.dashboardLayout.findFirst({
        where: {
          organizationId,
          isDefault: true,
        },
      });

      let dashboardLayout;

      if (existingLayout) {
        dashboardLayout = await prisma.dashboardLayout.update({
          where: {
            id: existingLayout.id,
          },
          data: {
            layout,
          },
        });
      } else {
        dashboardLayout = await prisma.dashboardLayout.create({
          data: {
            name: "Organization Default",
            layout,
            organizationId,
            userId: null,
            isDefault: true,
          },
        });
      }

      return res.json(dashboardLayout);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/widgets/catalog:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get available dashboard widgets
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Widget catalog
 */
dashboardRouter.get(
  "/widgets/catalog",
  async (req, res, next) => {
    try {
      return res.json([
        {
          module: "Sales",
          widgets: [
            {
              id: "pipeline",
              title: "Pipeline",
              minW: 2,
              minH: 2,
            },
            {
              id: "conversion-rate",
              title: "Conversion Rate",
              minW: 2,
              minH: 2,
            },
          ],
        },
        {
          module: "Finance",
          widgets: [
            {
              id: "cash-flow",
              title: "Cash Flow",
              minW: 2,
              minH: 2,
            },
            {
              id: "revenue",
              title: "Revenue",
              minW: 2,
              minH: 2,
            },
          ],
        },
        {
          module: "Operations",
          widgets: [
            {
              id: "inventory-risk",
              title: "Inventory Risk",
              minW: 2,
              minH: 2,
            },
          ],
        },
        {
          module: "HR",
          widgets: [
            {
              id: "attendance",
              title: "Attendance",
              minW: 2,
              minH: 2,
            },
          ],
        },
      ]);
    } catch (err) {
      return next(err);
    }
  }
);
/**
 * @openapi
 * /dashboard/stats:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get high-level dashboard summary stats (leads, deal value, revenue, overdue tasks, emails sent, calls today)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard stats cards data
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 leadsCount:
 *                   type: number
 *                 totalDealValue:
 *                   type: number
 *                 revenue:
 *                   type: number
 *                 overdueTasks:
 *                   type: number
 *                 emailsSent:
 *                   type: number
 *                 callsToday:
 *                   type: number
 *       400:
 *         description: Organization missing
 */
dashboardRouter.get(
  "/stats",
  requireAuth,
  requireOrganization,
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;

      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const [
        leadsCount,
        dealValueAgg,
        revenueAgg,
        overdueTasks,
        emailsSent,
        callsToday,
      ] = await Promise.all([
        prisma.lead.count({ where: { organizationId } }),
        prisma.deal.aggregate({
          where: { organizationId },
          _sum: { amount: true },
        }),
        prisma.revenue.aggregate({
          where: { organizationId },
          _sum: { amount: true },
        }),
        prisma.task.count({
          where: {
            organizationId,
            status: { not: "DONE" },
            dueDate: { lt: todayStart },
          },
        }),
        prisma.email.count({ where: { organizationId } }),
        prisma.call.count({
          where: { organizationId, createdAt: { gte: todayStart } },
        }),
      ]);

      return res.json({
        leadsCount,
        totalDealValue: dealValueAgg._sum.amount ?? 0,
        revenue: revenueAgg._sum.amount ?? 0,
        overdueTasks,
        emailsSent,
        callsToday,
      });
    } catch (err) {
      return next(err);
    }
  }
);
>>>>>>> ba2fe54 (add Integration domain schema foundation)
