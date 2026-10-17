import { z } from "zod";

/**
 * Schema for Morning Executive Briefing
 */
export const MorningBriefingSchema = z.object({
  greeting: z.string().min(1),
  summaryBullets: z.array(z.string()).min(1).max(6),
  overdueHighlight: z.string().min(1),
  topPriorityAction: z.string().min(1),
  confidenceScore: z.number().min(0).max(1).optional().default(0.95),
});

export type MorningBriefingResult = z.infer<typeof MorningBriefingSchema>;

/**
 * Fallback Briefing if Groq experiences network timeout or API error
 */
/**
 * Fallback Briefing if Groq experiences network timeout or API error.
 * Uses real deterministic context data rather than hardcoded mock facts.
 */
export function getFallbackBriefing(
  userName: string,
  role: string,
  context?: any
): MorningBriefingResult {
  const upperRole = (role || "").toUpperCase();
  const readableRole = upperRole.replace(/_/g, " ") || "Executive";

  const leads = context?.newLeadsCount ?? 0;
  const overdueTasks = context?.overdueTasksCount ?? 0;
  const highPriorityDue = context?.highPriorityTasksDueToday ?? 0;
  const deals = context?.recentDealsSummary ?? [];
  const overdueTasksSummary = context?.overdueTasksSummary ?? [];
  const overdueInvoices = context?.overdueInvoicesSummary ?? [];
  const activeProjects = context?.operationsSnapshot?.totalActiveProjects ?? 0;
  const totalEmployees = context?.hrSnapshot?.totalEmployees ?? 0;
  const todayAttendance = context?.hrSnapshot?.todayAttendanceCount ?? 0;
  const pendingLeaves = context?.hrSnapshot?.pendingLeaveRequestsCount ?? 0;
  const totalRevenue = context?.revenueSnapshot?.totalRevenue ?? 0;

  const summaryBullets: string[] = [];

  if (["HR", "HR_MANAGER", "HR_EXECUTIVE", "RECRUITER"].includes(upperRole)) {
    summaryBullets.push(
      totalEmployees > 0
        ? `${todayAttendance} of ${totalEmployees} active employees checked in today.`
        : "No active employee check-ins logged for today's shifts."
    );
    summaryBullets.push(
      pendingLeaves > 0
        ? `${pendingLeaves} pending employee leave application(s) awaiting manager clearance.`
        : "All employee leave applications are currently processed."
    );
    summaryBullets.push(
      overdueTasks > 0
        ? `${overdueTasks} team task(s) currently overdue.`
        : "Departmental task workflows are operating within scheduled deadlines."
    );

    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} workforce brief.`,
      summaryBullets,
      overdueHighlight:
        pendingLeaves > 0
          ? `${pendingLeaves} pending leave application(s) awaiting review.`
          : overdueTasks > 0
          ? `${overdueTasks} overdue departmental task(s).`
          : "No overdue human resources items requiring attention.",
      topPriorityAction:
        pendingLeaves > 0
          ? "Review and approve pending employee leave applications."
          : overdueTasks > 0
          ? "Follow up on overdue departmental tasks."
          : "Monitor employee shift schedules and attendance.",
      confidenceScore: 1.0,
    };
  }

  if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    summaryBullets.push(
      totalRevenue > 0
        ? `Total recorded revenue currently stands at $${totalRevenue.toLocaleString()}.`
        : "No revenue records recorded in the current active period."
    );
    summaryBullets.push(
      overdueInvoices.length > 0
        ? `${overdueInvoices.length} client invoice(s) are currently overdue.`
        : "No overdue client invoices detected in accounts receivable."
    );
    summaryBullets.push(
      overdueTasks > 0
        ? `${overdueTasks} financial or compliance task(s) past deadline.`
        : "All accounting and compliance deliverables are on schedule."
    );

    const overdueInvTotal = overdueInvoices.reduce((s: number, i: any) => s + (i.amount || 0), 0);

    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} financial surveillance brief.`,
      summaryBullets,
      overdueHighlight:
        overdueInvoices.length > 0
          ? `${overdueInvoices.length} overdue invoice(s) totaling $${overdueInvTotal.toLocaleString()}.`
          : "No overdue receivables currently flagged.",
      topPriorityAction:
        overdueInvoices.length > 0
          ? "Initiate collections and follow-up on overdue invoices."
          : "Review weekly cash margin and expense reconciliations.",
      confidenceScore: 1.0,
    };
  }

  if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    summaryBullets.push(
      activeProjects > 0
        ? `${activeProjects} active project container(s) currently underway.`
        : "No active project containers currently in progress."
    );
    summaryBullets.push(
      overdueTasks > 0
        ? `${overdueTasks} project task(s) past SLA deadline.`
        : "All project task milestones are currently on track."
    );
    summaryBullets.push(
      highPriorityDue > 0
        ? `${highPriorityDue} high-priority deliverable(s) due today.`
        : "No high-priority task deadlines due today."
    );

    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} operational brief.`,
      summaryBullets,
      overdueHighlight:
        overdueTasksSummary.length > 0
          ? `${overdueTasksSummary.length} overdue task(s): ${overdueTasksSummary.map((t: any) => t.title).join(", ")}.`
          : overdueTasks > 0
          ? `${overdueTasks} project task(s) past due date.`
          : "All operational deliverables and tasks are on track.",
      topPriorityAction:
        highPriorityDue > 0
          ? `Complete ${highPriorityDue} high-priority task(s) scheduled for today.`
          : overdueTasks > 0
          ? "Unblock overdue project deliverables."
          : "Review active project sprint status and milestones.",
      confidenceScore: 1.0,
    };
  }

  // Default / Sales / Executive / CEO
  summaryBullets.push(
    leads > 0
      ? `${leads} new lead${leads > 1 ? "s" : ""} captured in the past 24-48 hours.`
      : "No new leads captured in the past 24-48 hours."
  );
  summaryBullets.push(
    deals.length > 0
      ? `${deals.length} active deal movement(s) recorded in your pipeline.`
      : "Pipeline is steady with no recent deal stage transitions."
  );
  summaryBullets.push(
    overdueTasks > 0
      ? `${overdueTasks} task${overdueTasks > 1 ? "s" : ""} are currently overdue.`
      : "All scheduled tasks and deliverables are up to date."
  );

  return {
    greeting: `Good morning, ${userName}. Here is your ${readableRole} executive brief.`,
    summaryBullets,
    overdueHighlight:
      overdueTasksSummary.length > 0
        ? `${overdueTasksSummary.length} overdue task(s) requiring attention.`
        : overdueTasks > 0
        ? `${overdueTasks} task(s) past due date.`
        : "No critical overdue items flagged today.",
    topPriorityAction:
      highPriorityDue > 0
        ? `Focus on ${highPriorityDue} high-priority task(s) due today.`
        : overdueTasks > 0
        ? `Review and resolve ${overdueTasks} overdue task(s).`
        : deals.length > 0
        ? "Advance active pipeline opportunities toward closing."
        : "Review daily workspace priorities and customer touchpoints.",
    confidenceScore: 1.0,
  };
}

/**
 * Schema for Proactive Anomaly Alerts
 */
export const AnomalyCardSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(["HIGH", "MEDIUM", "LOW"]),
  title: z.string().min(1),
  metric: z.string().min(1),
  change: z.string().min(1),
  description: z.string().min(1),
  recommendation: z.string().min(1),
});

export const AnomalyListSchema = z.object({
  anomalies: z.array(AnomalyCardSchema),
});

export type AnomalyAlertResult = z.infer<typeof AnomalyCardSchema>;

/**
 * Fallback Anomaly list: Dynamically calculates anomalies from actual variances
 * in MetricBaselineComparison rather than returning static hardcoded cards.
 */
export function getFallbackAnomalies(
  _role?: string,
  comparisons?: Array<{
    metricName: string;
    currentValue: number;
    baseline7DayAvg: number;
    unit: string;
  }>
): { anomalies: AnomalyAlertResult[] } {
  if (!comparisons || comparisons.length === 0) {
    return { anomalies: [] };
  }

  const anomalies: AnomalyAlertResult[] = [];

  for (let i = 0; i < comparisons.length; i++) {
    const comp = comparisons[i];
    const baseline = comp.baseline7DayAvg;
    const current = comp.currentValue;

    if (baseline === 0 && current === 0) {
      continue;
    }

    const diff = current - baseline;
    const pctChange = baseline > 0 ? (diff / baseline) * 100 : (current > 0 ? 100 : 0);

    // Only flag genuine deviations of >= 10%
    if (Math.abs(pctChange) >= 10) {
      const sign = pctChange >= 0 ? "+" : "";
      const isNegativeTrend = pctChange < 0;
      anomalies.push({
        id: `anom-${i + 1}`,
        severity: Math.abs(pctChange) >= 25 ? "HIGH" : "MEDIUM",
        title: `${comp.metricName} ${pctChange > 0 ? "Surge" : "Drop"}`,
        metric: comp.metricName,
        change: `${sign}${Math.round(pctChange)}%`,
        description: `${comp.metricName} shifted to ${current} ${comp.unit} vs 7-day baseline of ${baseline} ${comp.unit}.`,
        recommendation: isNegativeTrend
          ? `Investigate operational bottlenecks impacting ${comp.metricName.toLowerCase()}.`
          : `Maintain cadence and build upon current momentum in ${comp.metricName.toLowerCase()}.`,
      });
    }
  }

  return { anomalies: anomalies.slice(0, 5) };
}

/**
 * Schema for Weekly Executive Briefing
 */
export const WeeklyBriefingSchema = z.object({
  summary: z.string().min(1),
  keyAchievements: z.array(z.string()),
  criticalRisks: z.array(z.string()),
  strategicPriorities: z.array(z.string())
});

export type WeeklyBriefingResult = z.infer<typeof WeeklyBriefingSchema>;

export function getFallbackWeeklyBriefing(context?: any): WeeklyBriefingResult {
  const leads = context?.newLeadsCount ?? 0;
  const wonDeals = context?.recentDealsSummary?.filter((d: any) => d.stage === "WON")?.length ?? 0;
  const overdueTasks = context?.overdueTasksSummary?.length ?? 0;

  const achievements = [];
  if (leads > 0) achievements.push(`Captured ${leads} new lead(s) across connected channels over the past 7 days.`);
  if (wonDeals > 0) achievements.push(`Successfully closed ${wonDeals} deal(s) in the pipeline.`);
  if (achievements.length === 0) achievements.push("Maintained foundational operations and ongoing customer workflows.");

  const risks = [];
  if (overdueTasks > 0) risks.push(`${overdueTasks} critical/overdue task(s) requiring immediate resolution.`);
  if (risks.length === 0) risks.push("No critical operational risks detected across tracked systems.");

  const priorities = [];
  if (overdueTasks > 0) priorities.push("Prioritize clearing overdue deliverable backlogs.");
  priorities.push("Maintain proactive customer communication and pipeline progression.");

  return {
    summary: `Weekly operational rollup: ${leads} new lead(s), ${wonDeals} deal(s) closed, and ${overdueTasks} overdue item(s) tracked.`,
    keyAchievements: achievements,
    criticalRisks: risks,
    strategicPriorities: priorities,
  };
}


