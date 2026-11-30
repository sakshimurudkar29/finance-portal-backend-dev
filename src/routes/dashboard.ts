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
import {
  fetchOvernightDashboardContext,
  fetchMetricComparisons,
  fetchWeeklyBriefingKpis,
  fetchDashboardHubOverview,
  fetchDashboardMyTasks,
  fetchDashboardPipeline,
  fetchDashboardAttentionItems,
  fetchDashboardActivityFeed,
  fetchDashboardModulesMetadata,
  fetchDashboardKpiStats,
} from "../services/dashboardDataService";
import { logger } from "../shared/logger";
import { generateMorningBriefing, generateWeeklyBriefing } from "../services/ai/dashboardBriefingService";
import { generateDashboardAnomalies } from "../services/ai/dashboardAnomalyService";
import { reconcilePnLExpenses } from "../services/finance/expenseCoordinator.service";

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
      const [revenue, deals, marketing, expenses, inventory, pnlExpenses] = await Promise.all([
        prisma.revenue.findMany({ where: { organizationId }, orderBy: { date: "asc" } }),
        prisma.deal.findMany({ where: { organizationId } }),
        prisma.marketingSpend.findMany({ where: { organizationId } }),
        prisma.expense.findMany({ where: { organizationId } }),
        prisma.inventory.findMany({ where: { organizationId } }),
        reconcilePnLExpenses(organizationId).catch(() => null),
      ]);

      const forecast = buildRevenueForecast(revenue, 90);
      const demand = computeDemandTrends(inventory, revenue);
      const unifiedExpenses = pnlExpenses?.validInternalExpenses?.length
        ? [...expenses, ...pnlExpenses.validInternalExpenses]
        : expenses;
      const drivers = computeRevenueDrivers(revenue, marketing, unifiedExpenses);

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
      const [
        revenue,
        marketing,
        expenses,
        pendingQuotes,
        pendingProposals,
        pendingAgentApprovals,
        pendingLeaves,
        pnlExpenses,
      ] = await Promise.all([
        prisma.revenue.findMany({ where: { organizationId } }),
        prisma.marketingSpend.findMany({ where: { organizationId } }),
        prisma.expense.findMany({ where: { organizationId } }),
        prisma.quote.count({ where: { organizationId, status: "PENDING_APPROVAL" } }),
        prisma.crmUpdateProposal.count({ where: { organizationId, status: "PENDING" } }),
        prisma.agentApprovalRequest.count({ where: { organizationId, status: "PENDING" } }),
        prisma.leaveRequest.count({ where: { employee: { organizationId }, status: "PENDING" } }),
        reconcilePnLExpenses(organizationId).catch(() => null),
      ]);
      const totalPendingApprovals =
        pendingQuotes + pendingProposals + pendingAgentApprovals + pendingLeaves;
      const unifiedExpenses = pnlExpenses?.validInternalExpenses?.length
        ? [...expenses, ...pnlExpenses.validInternalExpenses]
        : expenses;
      const drivers = computeRevenueDrivers(revenue, marketing, unifiedExpenses);

      return res.json({
        marginTrends: {
          margin: drivers.totals.margin,
          marginPct: drivers.totals.marginPct,
        },
        expensesSummary: {
          totalExpenses: pnlExpenses ? pnlExpenses.totalExpenses : drivers.totals.totalExpenses,
        },
        marketingPerformance: drivers.channels,
        approvalWorkflows: {
          pendingApprovals: totalPendingApprovals,
          breakdown: {
            quotes: pendingQuotes,
            crmProposals: pendingProposals,
            agentApprovals: pendingAgentApprovals,
            leaveRequests: pendingLeaves,
          },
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
  ["/operations", "/ops"],
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const [inventory, revenue] = await Promise.all([
        prisma.inventory.findMany({ where: { organizationId } }),
        prisma.revenue.findMany({ where: { organizationId } }),
      ]);
      const demand = computeDemandTrends(inventory, revenue);
      const highRiskItems = demand.inventoryRisk.filter((i) => i.risk === "HIGH");
      const optimizationSuggestions = highRiskItems.map((item) => ({
        sku: item.sku,
        name: item.name,
        action: "REORDER",
        recommendation: `Stock level (${item.quantity}) is below safety threshold (${item.safetyStock}). Reorder recommended.`,
        priority: "HIGH",
      }));

      return res.json({
        demandForecast: demand.demandTrend,
        inventoryRiskAlerts: demand.inventoryRisk.filter((i) => i.risk !== "LOW"),
        optimizationSuggestions,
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
 *     summary: Get high-level dashboard summary stats (leads, deal value, revenue, overdue tasks, emails sent, calls today, projects, deals, meetings, notifications, approvals)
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
 *                 activeProjects:
 *                   type: number
 *                 activeDeals:
 *                   type: number
 *                 upcomingMeetings:
 *                   type: number
 *                 unreadNotifications:
 *                   type: number
 *                 pendingApprovals:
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

      const now = new Date();
      const todayStart = new Date(now);
      todayStart.setHours(0, 0, 0, 0);

      const [
        leadsCount,
        dealValueAgg,
        revenueAgg,
        overdueTasks,
        emailsSent,
        callsToday,
        activeProjects,
        activeDeals,
        upcomingMeetings,
        unreadNotifications,
        pendingQuotes,
        pendingAgentApprovals,
        pendingCrmProposals,
        pendingLeaves,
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
        prisma.project.count({
          where: { organizationId, status: { in: ["NEW", "PLANNING", "ACTIVE"] } },
        }),
        prisma.deal.count({
          where: { organizationId, stage: { in: ["NEW", "WARM", "HOT"] } },
        }),
        prisma.meeting.count({
          where: { organizationId, startTime: { gte: now } },
        }),
        prisma.notification.count({
          where: { organizationId, userId: req.user!.userId, read: false },
        }),
        prisma.quote.count({
          where: { organizationId, status: "PENDING_APPROVAL" },
        }),
        prisma.agentApprovalRequest.count({
          where: { organizationId, status: "PENDING" },
        }),
        prisma.crmUpdateProposal.count({
          where: { organizationId, status: "PENDING" },
        }),
        prisma.leaveRequest.count({
          where: { employee: { organizationId }, status: "PENDING" },
        }),
      ]);

      const pendingApprovals =
        pendingQuotes + pendingAgentApprovals + pendingCrmProposals + pendingLeaves;

      return res.json({
        leadsCount,
        totalDealValue: dealValueAgg._sum.amount ?? 0,
        revenue: revenueAgg._sum.amount ?? 0,
        overdueTasks,
        emailsSent,
        callsToday,
        activeProjects,
        activeDeals,
        upcomingMeetings,
        unreadNotifications,
        pendingApprovals,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /api/dashboard/kpi-stats:
 *   get:
 *     tags: [Dashboard]
 *     summary: Get consolidated dashboard KPI statistics (six Key Metrics)
 *     description: Returns the six active numerical statistics displayed on the dashboard's Key Metrics section (leadsCount, totalDealValue, revenue, overdueTasks, emailsSent, callsToday).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: timezone
 *         schema:
 *           type: string
 *         description: Optional IANA timezone identifier (e.g. Asia/Kolkata, America/New_York)
 *       - in: query
 *         name: timezoneOffset
 *         schema:
 *           type: integer
 *         description: Optional client timezone offset in minutes (from Date.getTimezoneOffset())
 *     responses:
 *       200:
 *         description: Dashboard KPI statistics fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: "Dashboard KPI statistics fetched successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     leadsCount:
 *                       type: number
 *                       example: 125
 *                     totalDealValue:
 *                       type: number
 *                       example: 450000
 *                     revenue:
 *                       type: number
 *                       example: 320000
 *                     overdueTasks:
 *                       type: number
 *                       example: 8
 *                     emailsSent:
 *                       type: number
 *                       example: 340
 *                     callsToday:
 *                       type: number
 *                       example: 14
 *       401:
 *         description: Authentication required
 *       403:
 *         description: Organization required or insufficient dashboard.view permissions
 */
dashboardRouter.get(
  "/kpi-stats",
  requireAuth,
  requireOrganization,
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const organizationId = req.user!.organizationId!;
      const timezone = (req.query.timezone as string) || (req.headers["x-timezone"] as string) || undefined;
      const timezoneOffsetMinutes =
        req.query.timezoneOffset !== undefined && req.query.timezoneOffset !== ""
          ? Number(req.query.timezoneOffset)
          : undefined;

      const data = await fetchDashboardKpiStats(organizationId, {
        timezone,
        timezoneOffsetMinutes,
      });

      return res.json({
        success: true,
        message: "Dashboard KPI statistics fetched successfully",
        data,
      });
    } catch (err) {
      logger.error({ err, organizationId: req.user?.organizationId }, "Failed to fetch dashboard KPI statistics");
      return next(err);
    }
  }
);

/**
 * @openapi
 * components:
 *   schemas:
 *     DashboardHubOverview:
 *       type: object
 *       properties:
 *         user:
 *           type: object
 *           properties:
 *             id:
 *               type: string
 *             name:
 *               type: string
 *             email:
 *               type: string
 *             role:
 *               type: string
 *         organization:
 *           type: object
 *           properties:
 *             id:
 *               type: string
 *             name:
 *               type: string
 *         summary:
 *           type: object
 *           properties:
 *             myOpenTasksCount:
 *               type: number
 *             totalOpenTasksCount:
 *               type: number
 *             activeProjectsCount:
 *               type: number
 *             activeDealsCount:
 *               type: number
 *             pipelineTotalValue:
 *               type: number
 *             wonRevenue:
 *               type: number
 *             upcomingMeetingsCount:
 *               type: number
 *             unreadNotificationsCount:
 *               type: number
 *             pendingAttentionCount:
 *               type: number
 *         myTasks:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               title:
 *                 type: string
 *               priority:
 *                 type: string
 *               status:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               project:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         recentTasks:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               title:
 *                 type: string
 *               priority:
 *                 type: string
 *               status:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               assignedTo:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               project:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         activeProjects:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               name:
 *                 type: string
 *               status:
 *                 type: string
 *               startDate:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               endDate:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               _count:
 *                 type: object
 *                 properties:
 *                   tasks:
 *                     type: number
 *                   members:
 *                     type: number
 *               deepLink:
 *                 type: string
 *         workspacePages:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               title:
 *                 type: string
 *               icon:
 *                 type: string
 *                 nullable: true
 *               updatedAt:
 *                 type: string
 *                 format: date-time
 *               project:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         crm:
 *           type: object
 *           properties:
 *             recentDeals:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *                   amount:
 *                     type: number
 *                   currency:
 *                     type: string
 *                   stage:
 *                     type: string
 *                   closeDate:
 *                     type: string
 *                     format: date-time
 *                     nullable: true
 *                   assignedTo:
 *                     type: object
 *                     nullable: true
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                   deepLink:
 *                     type: string
 *             activeRisks:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   dealId:
 *                     type: string
 *                   riskType:
 *                     type: string
 *                   severity:
 *                     type: string
 *                   reason:
 *                     type: string
 *                   deal:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                   deepLink:
 *                     type: string
 *         salesExecution:
 *           type: object
 *           properties:
 *             upcomingMeetings:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   title:
 *                     type: string
 *                   startTime:
 *                     type: string
 *                     format: date-time
 *                   endTime:
 *                     type: string
 *                     format: date-time
 *                   joinUrl:
 *                     type: string
 *                     nullable: true
 *                   meetingLink:
 *                     type: string
 *                     nullable: true
 *                   location:
 *                     type: string
 *                     nullable: true
 *                   deepLink:
 *                     type: string
 *             activeSequences:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *                   status:
 *                     type: string
 *                   _count:
 *                     type: object
 *                     properties:
 *                       steps:
 *                         type: number
 *                       enrollments:
 *                         type: number
 *                   deepLink:
 *                     type: string
 *             pendingQuotes:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   quoteNumber:
 *                     type: string
 *                   status:
 *                     type: string
 *                   totalAmount:
 *                     type: number
 *                   currency:
 *                     type: string
 *                   validUntil:
 *                     type: string
 *                     format: date-time
 *                     nullable: true
 *                   deal:
 *                     type: object
 *                     nullable: true
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                   deepLink:
 *                     type: string
 *         attentionRequired:
 *           $ref: '#/components/schemas/DashboardAttentionItems'
 *         recentActivity:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               entityType:
 *                 type: string
 *               entityId:
 *                 type: string
 *               type:
 *                 type: string
 *               message:
 *                 type: string
 *               createdAt:
 *                 type: string
 *                 format: date-time
 *               createdBy:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         unreadNotifications:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               title:
 *                 type: string
 *               message:
 *                 type: string
 *               type:
 *                 type: string
 *               priority:
 *                 type: string
 *               entityType:
 *                 type: string
 *                 nullable: true
 *               entityId:
 *                 type: string
 *                 nullable: true
 *               deepLink:
 *                 type: string
 *                 nullable: true
 *               createdAt:
 *                 type: string
 *                 format: date-time
 *         modules:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               name:
 *                 type: string
 *               route:
 *                 type: string
 *               available:
 *                 type: boolean
 *               counts:
 *                 type: object
 *               shortcuts:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     label:
 *                       type: string
 *                     route:
 *                       type: string
 *
 *     DashboardAttentionItems:
 *       type: object
 *       properties:
 *         counts:
 *           type: object
 *           properties:
 *             total:
 *               type: number
 *             overdueTasks:
 *               type: number
 *             criticalRisks:
 *               type: number
 *             pendingQuotes:
 *               type: number
 *             pendingAgentApprovals:
 *               type: number
 *             pendingCrmProposals:
 *               type: number
 *             pendingLeaveRequests:
 *               type: number
 *             todayMeetings:
 *               type: number
 *         overdueTasks:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               title:
 *                 type: string
 *               priority:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *               assignedTo:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               project:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         criticalRisks:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               dealId:
 *                 type: string
 *               riskType:
 *                 type: string
 *               severity:
 *                 type: string
 *               reason:
 *                 type: string
 *               detectedAt:
 *                 type: string
 *                 format: date-time
 *               deal:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *                   amount:
 *                     type: number
 *                   stage:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         pendingQuotes:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               quoteNumber:
 *                 type: string
 *               status:
 *                 type: string
 *               totalAmount:
 *                 type: number
 *               currency:
 *                 type: string
 *               validUntil:
 *                 type: string
 *                 format: date-time
 *                 nullable: true
 *               deal:
 *                 type: object
 *                 nullable: true
 *                 properties:
 *                   id:
 *                     type: string
 *                   name:
 *                     type: string
 *               deepLink:
 *                 type: string
 *         pendingAgentApprovals:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               toolName:
 *                 type: string
 *               action:
 *                 type: string
 *               impact:
 *                 type: string
 *               status:
 *                 type: string
 *               createdAt:
 *                 type: string
 *                 format: date-time
 *               expiresAt:
 *                 type: string
 *                 format: date-time
 *               deepLink:
 *                 type: string
 *         pendingCrmProposals:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               targetEntityType:
 *                 type: string
 *               targetEntityId:
 *                 type: string
 *               field:
 *                 type: string
 *                 nullable: true
 *               riskLevel:
 *                 type: string
 *               rationale:
 *                 type: string
 *               status:
 *                 type: string
 *               createdAt:
 *                 type: string
 *                 format: date-time
 *               deepLink:
 *                 type: string
 *         pendingLeaveRequests:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               startDate:
 *                 type: string
 *                 format: date-time
 *               endDate:
 *                 type: string
 *                 format: date-time
 *               reason:
 *                 type: string
 *               type:
 *                 type: string
 *               status:
 *                 type: string
 *               createdAt:
 *                 type: string
 *                 format: date-time
 *               employee:
 *                 type: object
 *                 properties:
 *                   id:
 *                     type: string
 *                   department:
 *                     type: string
 *                   user:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       email:
 *                         type: string
 *               deepLink:
 *                 type: string
 *         todayMeetings:
 *           type: array
 *           items:
 *             type: object
 *             properties:
 *               id:
 *                 type: string
 *               title:
 *                 type: string
 *               startTime:
 *                 type: string
 *                 format: date-time
 *               endTime:
 *                 type: string
 *                 format: date-time
 *               joinUrl:
 *                 type: string
 *                 nullable: true
 *               meetingLink:
 *                 type: string
 *                 nullable: true
 *               location:
 *                 type: string
 *                 nullable: true
 *               dealId:
 *                 type: string
 *                 nullable: true
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               deepLink:
 *                 type: string
 */

/**
 * @openapi
 * /dashboard:
 *   get:
 *     tags: [Dashboard]
 *     summary: Central real-data dashboard hub overview
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Central dashboard hub overview payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/DashboardHubOverview'
 *
 * /dashboard/overview:
 *   get:
 *     tags: [Dashboard]
 *     summary: Central real-data dashboard hub overview (route alias)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Central dashboard hub overview payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/DashboardHubOverview'
 *
 * /dashboard/hub:
 *   get:
 *     tags: [Dashboard]
 *     summary: Central real-data dashboard hub overview (route alias)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Central dashboard hub overview payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/DashboardHubOverview'
 *
 * /api/dashboard:
 *   get:
 *     tags: [Dashboard]
 *     summary: Central real-data dashboard hub overview (API alias)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Central dashboard hub overview payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/DashboardHubOverview'
 *
 * /api/v1/dashboard:
 *   get:
 *     tags: [Dashboard]
 *     summary: Central real-data dashboard hub overview (API v1 alias)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Central dashboard hub overview payload
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/DashboardHubOverview'
 */
const getHubOverviewHandler = async (req: any, res: any, next: any) => {
  try {
    const hub = await fetchDashboardHubOverview(req.user!);
    return res.json(hub);
  } catch (err) {
    return next(err);
  }
};

dashboardRouter.get("/", requirePermission("dashboard.view"), getHubOverviewHandler);
dashboardRouter.get("/overview", requirePermission("dashboard.view"), getHubOverviewHandler);
dashboardRouter.get("/hub", requirePermission("dashboard.view"), getHubOverviewHandler);

/**
 * @openapi
 * /dashboard/my-tasks:
 *   get:
 *     tags: [Dashboard]
 *     summary: Tasks assigned to current authenticated user with pagination and filters
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *         description: Task status filter (TODO, IN_PROGRESS, DONE, or OPEN)
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *         description: Task priority filter (LOW, MEDIUM, HIGH)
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
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Paginated tasks for current user
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       title:
 *                         type: string
 *                       description:
 *                         type: string
 *                         nullable: true
 *                       status:
 *                         type: string
 *                       priority:
 *                         type: string
 *                       dueDate:
 *                         type: string
 *                         format: date-time
 *                         nullable: true
 *                       projectId:
 *                         type: string
 *                         nullable: true
 *                       project:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       updatedAt:
 *                         type: string
 *                         format: date-time
 *                       deepLink:
 *                         type: string
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 */
dashboardRouter.get(
  "/my-tasks",
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const result = await fetchDashboardMyTasks(req.user!, {
        status: req.query.status as string | undefined,
        priority: req.query.priority as string | undefined,
        page: req.query.page ? Number(req.query.page) : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/pipeline:
 *   get:
 *     tags: [Dashboard]
 *     summary: Real pipeline stage distribution and deal funnel metrics
 *     parameters:
 *       - in: query
 *         name: pipelineId
 *         schema:
 *           type: string
 *         description: Optional pipeline ID filter
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Pipeline stages and deal metrics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 pipelines:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       isActive:
 *                         type: boolean
 *                       stages:
 *                         type: array
 *                         items:
 *                           type: object
 *                           properties:
 *                             id:
 *                               type: string
 *                             name:
 *                               type: string
 *                             order:
 *                               type: integer
 *                 summary:
 *                   type: object
 *                   properties:
 *                     totalDeals:
 *                       type: number
 *                     totalValue:
 *                       type: number
 *                     wonDeals:
 *                       type: number
 *                     wonValue:
 *                       type: number
 *                     winRate:
 *                       type: number
 *                 stages:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       stage:
 *                         type: string
 *                       count:
 *                         type: number
 *                       value:
 *                         type: number
 */
dashboardRouter.get(
  "/pipeline",
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const result = await fetchDashboardPipeline(
        req.user!.organizationId!,
        req.query.pipelineId as string | undefined
      );
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/attention:
 *   get:
 *     tags: [Dashboard]
 *     summary: Items requiring user or administrative attention
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Actionable items breakdown
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/DashboardAttentionItems'
 */
dashboardRouter.get(
  "/attention",
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const items = await fetchDashboardAttentionItems(req.user!);
      return res.json(items);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/activity:
 *   get:
 *     tags: [Dashboard]
 *     summary: Organization activity audit feed
 *     parameters:
 *       - in: query
 *         name: entityType
 *         schema:
 *           type: string
 *         description: Filter by entity type (e.g. LEAD, DEAL, CONTACT, COMPANY)
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 15
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Paginated activity feed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       entityType:
 *                         type: string
 *                       entityId:
 *                         type: string
 *                       type:
 *                         type: string
 *                       message:
 *                         type: string
 *                       metadata:
 *                         type: object
 *                         nullable: true
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       createdBy:
 *                         type: object
 *                         nullable: true
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           email:
 *                             type: string
 *                       deepLink:
 *                         type: string
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 */
dashboardRouter.get(
  "/activity",
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const result = await fetchDashboardActivityFeed(
        req.user!.organizationId!,
        {
          entityType: req.query.entityType as string | undefined,
          page: req.query.page ? Number(req.query.page) : undefined,
          limit: req.query.limit ? Number(req.query.limit) : undefined,
        }
      );
      return res.json(result);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /dashboard/modules:
 *   get:
 *     tags: [Dashboard]
 *     summary: Available application modules with live counts and deep-link shortcuts
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Modules metadata and discovery info
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 modules:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       route:
 *                         type: string
 *                       available:
 *                         type: boolean
 *                       counts:
 *                         type: object
 *                         additionalProperties:
 *                           type: number
 *                       shortcuts:
 *                         type: array
 *                         items:
 *                           type: object
 *                           properties:
 *                             label:
 *                               type: string
 *                             route:
 *                               type: string
 */
dashboardRouter.get(
  "/modules",
  requirePermission("dashboard.view"),
  async (req, res, next) => {
    try {
      const modules = await fetchDashboardModulesMetadata(req.user!);
      return res.json({ modules });
    } catch (err) {
      return next(err);
    }
  }
);
