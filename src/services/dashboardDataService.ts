import { prisma } from "../lib/prisma";
import { AuthPayload } from "../middleware/auth";
import { OvernightDashboardContext } from "./ai/dashboardBriefingService";
import { MetricBaselineComparison } from "./ai/dashboardAnomalyService";
import { computeRevenueDrivers } from "./analyticsService";

export async function fetchOvernightDashboardContext(user: AuthPayload): Promise<OvernightDashboardContext> {
  const organizationId = user.organizationId || "";
  const userId = user.userId;
  const role = user.role;

  const dbUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true },
  });
  const userName = dbUser?.name || "User";

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [
    newLeadsCount,
    overdueTasksCount,
    highPriorityTasksDueToday,
    recentEmailsCount,
    recentDeals,
    revenueRows,
    marketingRows,
    expenseRows,
  ] = await Promise.all([
    prisma.lead.count({
      where: { organizationId, createdAt: { gte: yesterday } },
    }),
    prisma.task.count({
      where: {
        organizationId,
        status: { not: "DONE" },
        dueDate: { lt: today },
      },
    }),
    prisma.task.count({
      where: {
        organizationId,
        status: { not: "DONE" },
        priority: "HIGH",
        dueDate: { gte: today, lt: tomorrow },
      },
    }),
    prisma.email.count({
      where: { organizationId, createdAt: { gte: yesterday } },
    }),
    prisma.deal.findMany({
      where: { organizationId },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: { name: true, stage: true, amount: true },
    }),
    prisma.revenue.findMany({ where: { organizationId } }),
    prisma.marketingSpend.findMany({ where: { organizationId } }),
    prisma.expense.findMany({ where: { organizationId } }),
  ]);

  const drivers = computeRevenueDrivers(revenueRows, marketingRows, expenseRows);

  return {
    organizationId,
    userId,
    userName,
    role,
    newLeadsCount,
    overdueTasksCount,
    highPriorityTasksDueToday,
    unreadCommunicationsCount: recentEmailsCount,
    recentDealsSummary: recentDeals.map((d) => ({
      title: d.name,
      stage: d.stage,
      amount: d.amount,
    })),
    revenueSnapshot: {
      totalRevenue: drivers.totals.totalRevenue,
      marginPct: drivers.totals.marginPct,
    },
  };
}

export async function fetchMetricComparisons(organizationId: string): Promise<MetricBaselineComparison[]> {
  const now = new Date();
  const sevenDaysAgo = new Date(now);
  sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
  const fourteenDaysAgo = new Date(now);
  fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);

  const [
    currentLeads,
    previousLeads,
    currentWonDeals,
    previousWonDeals,
    currentTasksCompleted,
    previousTasksCompleted,
  ] = await Promise.all([
    prisma.lead.count({ where: { organizationId, createdAt: { gte: sevenDaysAgo } } }),
    prisma.lead.count({ where: { organizationId, createdAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.deal.count({ where: { organizationId, stage: "WON", updatedAt: { gte: sevenDaysAgo } } }),
    prisma.deal.count({ where: { organizationId, stage: "WON", updatedAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.task.count({ where: { organizationId, status: "DONE", updatedAt: { gte: sevenDaysAgo } } }),
    prisma.task.count({ where: { organizationId, status: "DONE", updatedAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
  ]);

  const comparisons: MetricBaselineComparison[] = [
    {
      metricName: "Weekly New Leads",
      currentValue: currentLeads,
      baseline7DayAvg: previousLeads,
      unit: "leads",
    },
    {
      metricName: "Weekly Closed Won Deals",
      currentValue: currentWonDeals,
      baseline7DayAvg: previousWonDeals,
      unit: "deals",
    },
    {
      metricName: "Weekly Tasks Completed",
      currentValue: currentTasksCompleted,
      baseline7DayAvg: previousTasksCompleted,
      unit: "tasks",
    },
  ];

  return comparisons;
}
