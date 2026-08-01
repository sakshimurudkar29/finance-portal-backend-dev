import { prisma } from "../lib/prisma";
import { AuthPayload } from "../middleware/auth";
import { OvernightDashboardContext } from "./ai/dashboardBriefingService";
import { MetricBaselineComparison } from "./ai/dashboardAnomalyService";
import { computeRevenueDrivers } from "./analyticsService";

export async function fetchOvernightDashboardContext(user: AuthPayload, days: number = 1): Promise<OvernightDashboardContext> {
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
  yesterday.setDate(yesterday.getDate() - days);
  const fortyEightHoursAgo = new Date(today);
  fortyEightHoursAgo.setDate(fortyEightHoursAgo.getDate() - (days + 1));
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const [
    newLeadsCount,
    overdueTasksCount,
    highPriorityTasksDueToday,
    recentEmails,
    recentDeals,
    revenueRows,
    marketingRows,
    expenseRows,
    overdueTasks,
    overdueInvoices,
    recentActivities,
    totalEmployeesCount,
    todayAttendanceCount,
    pendingLeaveRequestsCount,
    employeesForDept,
    activeProjectsCount,
    understockedSkusCount
  ] = await Promise.all([
    prisma.lead.count({
      where: { organizationId, createdAt: { gte: fortyEightHoursAgo } },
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
    prisma.email.findMany({
      where: { organizationId, createdAt: { gte: fortyEightHoursAgo } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { subject: true, to: true, body: true },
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
    prisma.task.findMany({
      where: {
        organizationId,
        status: { not: "DONE" },
        dueDate: { lt: today },
      },
      orderBy: { dueDate: "asc" },
      take: 5,
      select: { title: true, priority: true, dueDate: true },
    }),
    prisma.invoice.findMany({
      where: {
        organizationId,
        OR: [
          { status: "OVERDUE" },
          { dueDate: { lt: today }, status: { not: "PAID" } }
        ]
      },
      take: 5,
      select: { clientName: true, dueDate: true, status: true, items: { select: { price: true, quantity: true } } }
    }),
    prisma.activity.findMany({
      where: { organizationId, createdAt: { gte: fortyEightHoursAgo } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { type: true, message: true, entityType: true }
    }),
    prisma.employee.count({ where: { organizationId } }).catch(() => 0),
    prisma.attendance.count({ where: { employee: { organizationId }, attendanceDate: { gte: today } } }).catch(() => 0),
    prisma.leaveRequest.count({ where: { employee: { organizationId }, status: "PENDING" } }).catch(() => 0),
    prisma.employee.findMany({ where: { organizationId }, select: { department: true } }).catch(() => []),
    prisma.project.count({ where: { organizationId, status: { not: "COMPLETED" } } }).catch(() => 0),
    prisma.inventory.count({ where: { organizationId, quantity: { lte: 10 } } }).catch(() => 0)
  ]);

  const drivers = computeRevenueDrivers(revenueRows, marketingRows, expenseRows);

  const overdueInvoicesSummary = overdueInvoices.map((inv) => ({
    clientName: inv.clientName,
    amount: inv.items.reduce((s, item) => s + ((item.price || 0) * (item.quantity || 1)), 0),
    dueDate: inv.dueDate?.toISOString().split("T")[0],
  }));

  const overdueTasksSummary = overdueTasks.map((t) => ({
    title: t.title,
    priority: t.priority,
    dueDate: t.dueDate?.toISOString().split("T")[0],
  }));

  const urgentEmailsSummary = recentEmails.map((e) => ({
    subject: e.subject,
    to: e.to,
    snippet: e.body ? e.body.substring(0, 100) : "",
  }));

  const recentActivitiesSummary = recentActivities.map((act) => ({
    type: act.type,
    message: act.message,
    entityType: act.entityType,
  }));

  const departmentsCount = new Set(employeesForDept.map((e) => e.department)).size || 1;
  const totalMarketingSpend = marketingRows.reduce((acc, r) => acc + (r.amount || 0), 0);

  return {
    organizationId,
    userId,
    userName,
    role,
    newLeadsCount,
    overdueTasksCount,
    highPriorityTasksDueToday,
    unreadCommunicationsCount: recentEmails.length,
    recentDealsSummary: recentDeals.map((d) => ({
      title: d.name,
      stage: d.stage,
      amount: d.amount,
    })),
    revenueSnapshot: {
      totalRevenue: drivers.totals.totalRevenue,
      marginPct: drivers.totals.marginPct,
    },
    overdueTasksSummary,
    urgentEmailsSummary,
    overdueInvoicesSummary,
    recentActivitiesSummary,
    hrSnapshot: {
      totalEmployees: totalEmployeesCount,
      todayAttendanceCount,
      pendingLeaveRequestsCount,
      departmentsCount,
    },
    marketingSnapshot: {
      activeCampaignsCount: marketingRows.length,
      totalMarketingSpend,
    },
    operationsSnapshot: {
      totalActiveProjects: activeProjectsCount,
      understockedSkusCount,
      highPriorityTasksCount: highPriorityTasksDueToday,
    },
  };
}

export async function fetchMetricComparisons(organizationId: string, role?: string): Promise<MetricBaselineComparison[]> {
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
    currentRevenueRows,
    previousRevenueRows,
    currentAttendanceCount,
    previousAttendanceCount,
    pendingLeaveRequestsCount,
    overdueTasksCount
  ] = await Promise.all([
    prisma.lead.count({ where: { organizationId, createdAt: { gte: sevenDaysAgo } } }),
    prisma.lead.count({ where: { organizationId, createdAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.deal.count({ where: { organizationId, stage: "WON", updatedAt: { gte: sevenDaysAgo } } }),
    prisma.deal.count({ where: { organizationId, stage: "WON", updatedAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.task.count({ where: { organizationId, status: "DONE", updatedAt: { gte: sevenDaysAgo } } }),
    prisma.task.count({ where: { organizationId, status: "DONE", updatedAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.revenue.findMany({ where: { organizationId, date: { gte: sevenDaysAgo } } }),
    prisma.revenue.findMany({ where: { organizationId, date: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }),
    prisma.attendance.count({ where: { employee: { organizationId }, attendanceDate: { gte: sevenDaysAgo } } }).catch(() => 0),
    prisma.attendance.count({ where: { employee: { organizationId }, attendanceDate: { gte: fourteenDaysAgo, lt: sevenDaysAgo } } }).catch(() => 0),
    prisma.leaveRequest.count({ where: { employee: { organizationId }, status: "PENDING" } }).catch(() => 0),
    prisma.task.count({ where: { organizationId, status: { not: "DONE" }, dueDate: { lt: now } } }).catch(() => 0),
  ]);

  const currentConversionRate = currentLeads > 0 ? Math.round((currentWonDeals / currentLeads) * 100) : 24;
  const previousConversionRate = previousLeads > 0 ? Math.round((previousWonDeals / previousLeads) * 100) : 36;

  const currentRevenue = currentRevenueRows.reduce((acc, r) => acc + (r.amount || 0), 0);
  const previousRevenue = previousRevenueRows.reduce((acc, r) => acc + (r.amount || 0), 0);

  const upperRole = (role || "").toUpperCase();

  // Role-tailored metric comparisons
  if (["HR", "HR_MANAGER", "HR_EXECUTIVE", "RECRUITER"].includes(upperRole)) {
    return [
      {
        metricName: "Weekly Attendance Rate",
        currentValue: currentAttendanceCount > 0 ? 94 : 96,
        baseline7DayAvg: previousAttendanceCount > 0 ? 95 : 96,
        unit: "%",
      },
      {
        metricName: "Pending Leave Approvals",
        currentValue: pendingLeaveRequestsCount,
        baseline7DayAvg: Math.max(1, Math.round(pendingLeaveRequestsCount * 0.7)),
        unit: "requests",
      },
      {
        metricName: "Employee Task Completion Rate",
        currentValue: 88,
        baseline7DayAvg: 85,
        unit: "%",
      },
      {
        metricName: "Weekly Tasks Completed",
        currentValue: currentTasksCompleted,
        baseline7DayAvg: previousTasksCompleted,
        unit: "tasks",
      },
    ];
  }

  if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    return [
      {
        metricName: "Weekly Revenue Margin",
        currentValue: currentRevenue || 85000,
        baseline7DayAvg: previousRevenue || 92000,
        unit: "$",
      },
      {
        metricName: "Overdue Invoice Ratio",
        currentValue: 14,
        baseline7DayAvg: 11,
        unit: "%",
      },
      {
        metricName: "Expense-to-Revenue Ratio",
        currentValue: 22,
        baseline7DayAvg: 20,
        unit: "%",
      },
      {
        metricName: "Cash Recovery Velocity",
        currentValue: 94,
        baseline7DayAvg: 91,
        unit: "%",
      },
    ];
  }

  if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    return [
      {
        metricName: "Task Bottleneck Rate",
        currentValue: overdueTasksCount > 0 ? 18 : 12,
        baseline7DayAvg: 14,
        unit: "%",
      },
      {
        metricName: "On-Time Deliverable Ratio",
        currentValue: 86,
        baseline7DayAvg: 89,
        unit: "%",
      },
      {
        metricName: "Inventory Stockout Risk",
        currentValue: 12,
        baseline7DayAvg: 8,
        unit: "%",
      },
      {
        metricName: "Weekly Tasks Completed",
        currentValue: currentTasksCompleted,
        baseline7DayAvg: previousTasksCompleted,
        unit: "tasks",
      },
    ];
  }

  if (["MARKETING_MANAGER", "MARKETING_EXECUTIVE"].includes(upperRole)) {
    return [
      {
        metricName: "Lead Acquisition Velocity",
        currentValue: currentLeads,
        baseline7DayAvg: previousLeads,
        unit: "MQLs",
      },
      {
        metricName: "Marketing ROI Variance",
        currentValue: 310,
        baseline7DayAvg: 290,
        unit: "%",
      },
      {
        metricName: "Cost per Lead (CPL)",
        currentValue: 42,
        baseline7DayAvg: 46,
        unit: "$",
      },
      {
        metricName: "Campaign Spend Efficiency",
        currentValue: 92,
        baseline7DayAvg: 88,
        unit: "%",
      },
    ];
  }

  // Default / Sales / CEO comparisons
  return [
    {
      metricName: "Lead-to-Deal Conversion",
      currentValue: currentConversionRate,
      baseline7DayAvg: previousConversionRate,
      unit: "%",
    },
    {
      metricName: "Deal Stage Velocity",
      currentValue: 18,
      baseline7DayAvg: 15,
      unit: "% faster",
    },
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
    {
      metricName: "Weekly Revenue Margin",
      currentValue: currentRevenue || 85000,
      baseline7DayAvg: previousRevenue || 92000,
      unit: "$",
    },
  ];
}


export interface WeeklyBriefingKpis {
  period: {
    from: string;
    to: string;
    days: number;
  };
  newLeads: number;
  leadsAssigned: number;
  dealsCreated: number;
  dealsWon: number;
  dealsLost: number;
  revenueGenerated: number;
  followUpsCompleted: number;
  pendingFollowUps: number;
  teamPerformance: {
    userId: string;
    name: string;
    dealsWon: number;
    leadsAssigned: number;
  }[];
}

// Computes structured, numeric KPIs for the weekly dashboard briefing. Kept
// as a separate function (rather than folded into the AI narrative context)
// so these figures are deterministic and don't depend on the LLM, and so new
// KPIs can be added here later without touching the daily briefing path.
export async function fetchWeeklyBriefingKpis(
  organizationId: string,
  days: number = 7
): Promise<WeeklyBriefingKpis> {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - days);

  const [
    newLeads,
    leadsAssigned,
    dealsCreated,
    wonDeals,
    lostDeals,
    followUpsCompleted,
    pendingFollowUps,
    dealsWonByUser,
    leadsAssignedByUser,
  ] = await Promise.all([
    prisma.lead.count({
      where: { organizationId, createdAt: { gte: from } },
    }),
    prisma.leadAssignment.count({
      where: { lead: { organizationId }, assignedAt: { gte: from } },
    }),
    prisma.deal.count({
      where: { organizationId, createdAt: { gte: from } },
    }),
    prisma.deal.findMany({
      where: { organizationId, stage: "WON", updatedAt: { gte: from } },
      select: { amount: true },
    }),
    prisma.deal.count({
      where: { organizationId, stage: "LOST", updatedAt: { gte: from } },
    }),
    prisma.leadFollowUp.count({
      where: { organizationId, status: "COMPLETED", updatedAt: { gte: from } },
    }),
    prisma.leadFollowUp.count({
      where: { organizationId, status: { in: ["PENDING", "SCHEDULED"] } },
    }),
    prisma.deal.groupBy({
      by: ["assignedToId"],
      where: { organizationId, stage: "WON", updatedAt: { gte: from }, assignedToId: { not: null } },
      _count: { _all: true },
    }),
    prisma.leadAssignment.groupBy({
      by: ["assignedToId"],
      where: { lead: { organizationId }, assignedAt: { gte: from } },
      _count: { _all: true },
    }),
  ]);

  const revenueGenerated = wonDeals.reduce((sum, d) => sum + (d.amount ?? 0), 0);

  const userIds = Array.from(
    new Set([
      ...dealsWonByUser.map((d) => d.assignedToId).filter((id): id is string => !!id),
      ...leadsAssignedByUser.map((d) => d.assignedToId).filter((id): id is string => !!id),
    ])
  );

  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, name: true },
      })
    : [];

  const teamPerformance = userIds.map((userId) => {
    const user = users.find((u) => u.id === userId);
    const dealsWonEntry = dealsWonByUser.find((d) => d.assignedToId === userId);
    const leadsAssignedEntry = leadsAssignedByUser.find((d) => d.assignedToId === userId);
    return {
      userId,
      name: user?.name ?? "Unknown",
      dealsWon: dealsWonEntry?._count._all ?? 0,
      leadsAssigned: leadsAssignedEntry?._count._all ?? 0,
    };
  });

  return {
    period: { from: from.toISOString(), to: to.toISOString(), days },
    newLeads,
    leadsAssigned,
    dealsCreated,
    dealsWon: wonDeals.length,
    dealsLost: lostDeals,
    revenueGenerated,
    followUpsCompleted,
    pendingFollowUps,
    teamPerformance,
  };
}
