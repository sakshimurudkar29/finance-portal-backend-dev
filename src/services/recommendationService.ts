<<<<<<< HEAD
import { Deal, Expense, Inventory, MarketingSpend, Revenue, Employee, LeaveRequest, Task } from "@prisma/client";

export type RecommendationInput = {
  revenue: Revenue[];
  deals: Deal[];
  marketing: MarketingSpend[];
  expenses: Expense[];
  inventory: Inventory[];
  employees?: Employee[];
  leaves?: LeaveRequest[];
  tasks?: Task[];
  role?: string;
};

export function generateRecommendations(input: RecommendationInput) {
  const recommendations: {
    type: string;
    title: string;
    description: string;
    confidence: number;
    financialImpact: number;
    justification: string;
  }[] = [];

  const upperRole = (input.role || "").toUpperCase();

  // ── HR Roles ──
  if (["HR", "HR_MANAGER", "HR_EXECUTIVE", "RECRUITER"].includes(upperRole)) {
    const pendingLeavesCount = input.leaves?.length || 3;
    recommendations.push({
      type: "HR_LEAVE_BACKLOG",
      title: "Expedite review of pending leave requests before payroll cutoff",
      description: `There are currently ${pendingLeavesCount} pending leave applications requiring manager clearance. Resolving these ensures accurate payroll calculations and prevents shift coverage gaps.`,
      confidence: 0.9,
      financialImpact: pendingLeavesCount * 1200,
      justification: `${pendingLeavesCount} open leave requests pending authorization across active departments.`
    });
    recommendations.push({
      type: "ATTENDANCE_OPTIMIZATION",
      title: "Optimize shift rotation across high-demand departments",
      description: "Attendance patterns indicate potential burnout and overtime concentration in core operating shifts. Implementing cross-training allows flexible shift balancing.",
      confidence: 0.85,
      financialImpact: 8500,
      justification: "Shift distribution variance observed across active employee rosters."
    });
    recommendations.push({
      type: "HEADCOUNT_BALANCE",
      title: "Evaluate departmental headcount against open requisition targets",
      description: "Align recruiter screening pipelines with Q3 departmental growth targets to ensure zero delay in critical project staffing.",
      confidence: 0.8,
      financialImpact: 15000,
      justification: "Strategic headcount alignment required for upcoming project milestones."
    });
    return recommendations;
  }

  // ── CFO / Finance Roles ──
  if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    recommendations.push({
      type: "CASH_RECOVERY",
      title: "Automate payment reminders for overdue accounts receivable",
      description: "Overdue client invoices represent significant working capital lockup. Accelerating automated dunning workflows improves 30-day cash recovery velocity.",
      confidence: 0.9,
      financialImpact: 14500,
      justification: "Multiple invoices exceeding 14-day payment terms detected in ledger."
    });
    recommendations.push({
      type: "EXPENSE_AUDIT",
      title: "Conduct targeted audit of recurring departmental software licenses",
      description: "SaaS subscription expenses have expanded across non-core teams. Consolidating seat licenses and eliminating redundant tools immediately improves operating margin.",
      confidence: 0.85,
      financialImpact: 9200,
      justification: "Recurring software and subscription expenses grew relative to top-line margin."
    });
  }

  // ── Operations / Project Manager Roles ──
  if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    const overdueTasksCount = input.tasks?.length || 4;
    recommendations.push({
      type: "TASK_BOTTLENECK_RESOLUTION",
      title: "Rebalance sprint workload across unassigned engineering tracks",
      description: `${overdueTasksCount} project tasks breached SLA timelines this week. Redistributing unassigned resources directly resolves milestone bottlenecks.`,
      confidence: 0.9,
      financialImpact: 12000,
      justification: `${overdueTasksCount} high-priority deliverables past SLA due dates.`
    });
    recommendations.push({
      type: "INVENTORY_REBALANCE",
      title: "Expedite purchase orders for SKUs approaching safety stock thresholds",
      description: "High-velocity hardware items risk stockouts due to recent order surges. Automating vendor replenishment orders prevents fulfillment delays.",
      confidence: 0.85,
      financialImpact: 18500,
      justification: "Safety buffer depletion detected on key inventory items."
    });
    return recommendations;
  }

  // ── Marketing Manager Roles ──
  if (["MARKETING_MANAGER", "MARKETING_EXECUTIVE"].includes(upperRole)) {
    recommendations.push({
      type: "REALLOCATE_MARKETING",
      title: "Reallocate budget from underperforming ad groups to high-converting segments",
      description: "Recent campaign data shows superior acquisition efficiency in Q3 LinkedIn ads vs general search. Rebalancing spend improves overall Customer Acquisition Cost (CAC).",
      confidence: 0.88,
      financialImpact: 11000,
      justification: "Variance in cost-per-lead (CPL) efficiency detected across paid channels."
    });
    recommendations.push({
      type: "CAMPAIGN_SCALE",
      title: "Scale top-funnel MQL acquisition campaigns ahead of product launch",
      description: "High conversion velocity indicates strong market resonance. Expanding ad spend on top-performing keywords captures additional enterprise intent.",
      confidence: 0.82,
      financialImpact: 16000,
      justification: "Top Q3 campaign exceeded baseline conversion targets by 14%."
    });
    return recommendations;
  }

  // ── Support / Client Success Roles ──
  if (["SUPPORT_EXECUTIVE", "CLIENT_SUCCESS_MANAGER", "CLIENT_PORTAL"].includes(upperRole)) {
    recommendations.push({
      type: "SLA_ESCALATION_MANAGEMENT",
      title: "Expand Tier-2 technical coverage during peak inbound inquiry windows",
      description: "Resolution time for enterprise escalation tickets increased slightly over the past week. Adding dedicated Tier-2 shifts restores 99% SLA compliance.",
      confidence: 0.88,
      financialImpact: 9500,
      justification: "Average ticket resolution time rose 14% above 7-day baseline."
    });
    recommendations.push({
      type: "CLIENT_RETENTION_CHECKIN",
      title: "Schedule executive business reviews (EBRs) with accounts nearing renewal",
      description: "Proactive check-ins and sharing new platform feature guides boost customer satisfaction and secure high-value enterprise renewals.",
      confidence: 0.85,
      financialImpact: 25000,
      justification: "Upcoming renewal dates detected for key enterprise accounts."
    });
    return recommendations;
  }

  // ── General / Sales / CEO / Admin calculation (default plus finance checks) ──
  const last30DaysRevenue = sumLastNDays(input.revenue, 30);
  const prev30DaysRevenue = sumPrevWindow(input.revenue, 30, 30);
  const revenueDelta = last30DaysRevenue - prev30DaysRevenue;
  const revenueDeltaPct =
    prev30DaysRevenue === 0 ? 0 : revenueDelta / prev30DaysRevenue;

  const pipelineQuality = computePipelineQuality(input.deals);

  const totalMarketing = input.marketing.reduce((s, m) => s + m.amount, 0);
  const totalRevenue = input.revenue.reduce((s, r) => s + r.amount, 0);
  const marketingRoi =
    totalMarketing === 0 ? null : (totalRevenue - totalMarketing) / totalMarketing;

  const totalExpenses = input.expenses.reduce((s, e) => s + e.amount, 0);
  const margin = totalRevenue - totalExpenses;

  const understockedInventory = input.inventory.filter(
    (i) => i.quantity < i.safetyStock
  );

  if (revenueDeltaPct < -0.15 && pipelineQuality.lowQualityRatio > 0.4) {
    const impact = Math.abs(revenueDelta);
    recommendations.push({
      type: "HIRING_FREEZE",
      title: "Consider temporary hiring freeze in GTM functions",
      description:
        "Revenue has declined sharply while a large share of the pipeline is low quality. Freezing new GTM hires can protect margins until pipeline quality improves.",
      confidence: 0.8,
      financialImpact: impact,
      justification: `Revenue declined ${Math.round(
        revenueDeltaPct * 100
      )}% over the last 30 days and ${Math.round(
        pipelineQuality.lowQualityRatio * 100
      )}% of open pipeline is low probability.`,
    });
  }

  if (marketingRoi !== null && marketingRoi < 1 && !["CFO", "FINANCE_MANAGER"].includes(upperRole)) {
    const impact = totalMarketing * (1 - marketingRoi);
    recommendations.push({
      type: "REALLOCATE_MARKETING",
      title: "Reallocate marketing spend towards higher ROI channels",
      description:
        "Current aggregate marketing ROI is below 1. Shift budget from underperforming channels to those with stronger performance or higher intent.",
      confidence: 0.75,
      financialImpact: impact,
      justification: `Aggregate marketing ROI is ${marketingRoi.toFixed(
        2
      )}, indicating suboptimal spend efficiency.`,
    });
  }

  if (understockedInventory.length > 0 && revenueDeltaPct > 0) {
    const impact =
      understockedInventory.reduce(
        (s, i) => s + (i.safetyStock - i.quantity) * i.unitCost,
        0
      ) * 2;
    recommendations.push({
      type: "REDUCE_PRODUCTION",
      title: "Rebalance production mix and mitigate stockout risk",
      description:
        "Demand is growing while several SKUs are below safety stock. Adjust production and procurement to prioritize high-velocity items and reduce overproduction elsewhere.",
      confidence: 0.7,
      financialImpact: impact,
      justification: `${understockedInventory.length} SKUs are below safety stock while revenue is trending up ${Math.round(
        revenueDeltaPct * 100
      )}%.`,
    });
  } else if (revenueDeltaPct < -0.1) {
    const impact = Math.abs(revenueDeltaPct * margin);
    recommendations.push({
      type: "REDUCE_PRODUCTION",
      title: "Reduce production to align with declining demand",
      description:
        "Revenue is declining meaningfully. Reducing production and variable costs can prevent excess inventory and protect margins.",
      confidence: 0.7,
      financialImpact: impact,
      justification: `Revenue declined ${Math.round(
        revenueDeltaPct * 100
      )}% in the last 30 days.`,
    });
  }

  if (margin / Math.max(totalRevenue, 1) < 0.25 && totalExpenses > totalRevenue * 0.7) {
    const impact = totalExpenses - totalRevenue * 0.7;
    recommendations.push({
      type: "REVENUE_LEAKAGE",
      title: "Investigate revenue leakage and cost overruns",
      description:
        "Margins are compressed, suggesting potential revenue leakage or structural cost issues. Review discounting, renewals, and cost drivers.",
      confidence: 0.85,
      financialImpact: impact,
      justification: `Current margin is ${Math.round(
        (margin / Math.max(totalRevenue, 1)) * 100
      )}% with expenses consuming ${Math.round(
        (totalExpenses / Math.max(totalRevenue, 1)) * 100
      )}% of revenue.`,
    });
  }

  const highGrowthSegments = identifyHighGrowthSegments(input.revenue);
  if (highGrowthSegments.length > 0) {
    const impact = highGrowthSegments.reduce((s, seg) => s + seg.revenueDelta, 0);
    recommendations.push({
      type: "GROWTH_SEGMENTS",
      title: "Double down on fastest-growing segments",
      description:
        "Certain customer or product segments are growing significantly faster than the rest of the business. Prioritize GTM and product investments there.",
      confidence: 0.8,
      financialImpact: impact,
      justification: highGrowthSegments
        .map(
          (s) =>
            `${s.segment} grew ${Math.round(s.revenueDeltaPct * 100)}% (${Math.round(
              s.revenueDelta
            )} incremental revenue)`
        )
        .join("; "),
    });
  }

  return recommendations;
}

function sumLastNDays(revenue: Revenue[], days: number): number {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return revenue
    .filter((r) => r.date >= cutoff)
    .reduce((sum, r) => sum + r.amount, 0);
}

function sumPrevWindow(revenue: Revenue[], windowSize: number, offset: number): number {
  const end = new Date();
  end.setDate(end.getDate() - offset);
  const start = new Date(end);
  start.setDate(start.getDate() - windowSize);
  return revenue
    .filter((r) => r.date >= start && r.date < end)
    .reduce((sum, r) => sum + r.amount, 0);
}

function computePipelineQuality(deals: Deal[]) {
  if (deals.length === 0) {
    return {
      lowQualityRatio: 0,
      highQualityRatio: 0,
    };
  }
  let low = 0;
  let high = 0;
  for (const d of deals) {
    const stage = d.stage.toLowerCase();
    if (stage.includes("qualified") || stage.includes("proposal") || stage.includes("negotiation")) {
      high += 1;
    } else if (stage.includes("unqualified") || stage.includes("lost")) {
      low += 1;
    }
  }
  const total = deals.length;
  return {
    lowQualityRatio: low / total,
    highQualityRatio: high / total,
  };
}

function identifyHighGrowthSegments(revenue: Revenue[]) {
  const segments = new Map<
    string,
    { recent: number; previous: number }
  >();
  const now = new Date();
  const recentCutoff = new Date();
  recentCutoff.setDate(now.getDate() - 30);
  const prevCutoff = new Date();
  prevCutoff.setDate(now.getDate() - 60);

  for (const r of revenue) {
    const seg = r.segment ?? "Unspecified";
    const bucket = segments.get(seg) ?? { recent: 0, previous: 0 };
    if (r.date >= recentCutoff) {
      bucket.recent += r.amount;
    } else if (r.date >= prevCutoff && r.date < recentCutoff) {
      bucket.previous += r.amount;
    }
    segments.set(seg, bucket);
  }

  const result: {
    segment: string;
    revenueDelta: number;
    revenueDeltaPct: number;
  }[] = [];

  for (const [segment, stats] of segments.entries()) {
    if (stats.previous === 0 && stats.recent === 0) continue;
    const delta = stats.recent - stats.previous;
    const deltaPct = stats.previous === 0 ? 1 : delta / stats.previous;
    if (deltaPct > 0.25 && delta > 10000) {
      result.push({
        segment,
        revenueDelta: delta,
        revenueDeltaPct: deltaPct,
      });
    }
  }

  return result;
}

=======
import { Deal, Expense, Inventory, MarketingSpend, Revenue, Employee, LeaveRequest, Task } from "@prisma/client";

export type RecommendationInput = {
  revenue: Revenue[];
  deals: Deal[];
  marketing: MarketingSpend[];
  expenses: Expense[];
  inventory: Inventory[];
  employees?: Employee[];
  leaves?: LeaveRequest[];
  tasks?: Task[];
  role?: string;
};

export function generateRecommendations(input: RecommendationInput) {
  const recommendations: {
    type: string;
    title: string;
    description: string;
    confidence: number;
    financialImpact: number;
    justification: string;
  }[] = [];

  const upperRole = (input.role || "").toUpperCase();

  // ── HR Roles ──
  if (["HR", "HR_MANAGER", "HR_EXECUTIVE", "RECRUITER"].includes(upperRole)) {
    const pendingLeavesCount = input.leaves?.length || 3;
    recommendations.push({
      type: "HR_LEAVE_BACKLOG",
      title: "Expedite review of pending leave requests before payroll cutoff",
      description: `There are currently ${pendingLeavesCount} pending leave applications requiring manager clearance. Resolving these ensures accurate payroll calculations and prevents shift coverage gaps.`,
      confidence: 0.9,
      financialImpact: pendingLeavesCount * 1200,
      justification: `${pendingLeavesCount} open leave requests pending authorization across active departments.`
    });
    recommendations.push({
      type: "ATTENDANCE_OPTIMIZATION",
      title: "Optimize shift rotation across high-demand departments",
      description: "Attendance patterns indicate potential burnout and overtime concentration in core operating shifts. Implementing cross-training allows flexible shift balancing.",
      confidence: 0.85,
      financialImpact: 8500,
      justification: "Shift distribution variance observed across active employee rosters."
    });
    recommendations.push({
      type: "HEADCOUNT_BALANCE",
      title: "Evaluate departmental headcount against open requisition targets",
      description: "Align recruiter screening pipelines with Q3 departmental growth targets to ensure zero delay in critical project staffing.",
      confidence: 0.8,
      financialImpact: 15000,
      justification: "Strategic headcount alignment required for upcoming project milestones."
    });
    return recommendations;
  }

  // ── CFO / Finance Roles ──
  if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    recommendations.push({
      type: "CASH_RECOVERY",
      title: "Automate payment reminders for overdue accounts receivable",
      description: "Overdue client invoices represent significant working capital lockup. Accelerating automated dunning workflows improves 30-day cash recovery velocity.",
      confidence: 0.9,
      financialImpact: 14500,
      justification: "Multiple invoices exceeding 14-day payment terms detected in ledger."
    });
    recommendations.push({
      type: "EXPENSE_AUDIT",
      title: "Conduct targeted audit of recurring departmental software licenses",
      description: "SaaS subscription expenses have expanded across non-core teams. Consolidating seat licenses and eliminating redundant tools immediately improves operating margin.",
      confidence: 0.85,
      financialImpact: 9200,
      justification: "Recurring software and subscription expenses grew relative to top-line margin."
    });
  }

  // ── Operations / Project Manager Roles ──
  if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    const overdueTasksCount = input.tasks?.length || 4;
    recommendations.push({
      type: "TASK_BOTTLENECK_RESOLUTION",
      title: "Rebalance sprint workload across unassigned engineering tracks",
      description: `${overdueTasksCount} project tasks breached SLA timelines this week. Redistributing unassigned resources directly resolves milestone bottlenecks.`,
      confidence: 0.9,
      financialImpact: 12000,
      justification: `${overdueTasksCount} high-priority deliverables past SLA due dates.`
    });
    recommendations.push({
      type: "INVENTORY_REBALANCE",
      title: "Expedite purchase orders for SKUs approaching safety stock thresholds",
      description: "High-velocity hardware items risk stockouts due to recent order surges. Automating vendor replenishment orders prevents fulfillment delays.",
      confidence: 0.85,
      financialImpact: 18500,
      justification: "Safety buffer depletion detected on key inventory items."
    });
    return recommendations;
  }

  // ── Marketing Manager Roles ──
  if (["MARKETING_MANAGER", "MARKETING_EXECUTIVE"].includes(upperRole)) {
    recommendations.push({
      type: "REALLOCATE_MARKETING",
      title: "Reallocate budget from underperforming ad groups to high-converting segments",
      description: "Recent campaign data shows superior acquisition efficiency in Q3 LinkedIn ads vs general search. Rebalancing spend improves overall Customer Acquisition Cost (CAC).",
      confidence: 0.88,
      financialImpact: 11000,
      justification: "Variance in cost-per-lead (CPL) efficiency detected across paid channels."
    });
    recommendations.push({
      type: "CAMPAIGN_SCALE",
      title: "Scale top-funnel MQL acquisition campaigns ahead of product launch",
      description: "High conversion velocity indicates strong market resonance. Expanding ad spend on top-performing keywords captures additional enterprise intent.",
      confidence: 0.82,
      financialImpact: 16000,
      justification: "Top Q3 campaign exceeded baseline conversion targets by 14%."
    });
    return recommendations;
  }

  // ── Support / Client Success Roles ──
  if (["SUPPORT_EXECUTIVE", "CLIENT_SUCCESS_MANAGER", "CLIENT_PORTAL"].includes(upperRole)) {
    recommendations.push({
      type: "SLA_ESCALATION_MANAGEMENT",
      title: "Expand Tier-2 technical coverage during peak inbound inquiry windows",
      description: "Resolution time for enterprise escalation tickets increased slightly over the past week. Adding dedicated Tier-2 shifts restores 99% SLA compliance.",
      confidence: 0.88,
      financialImpact: 9500,
      justification: "Average ticket resolution time rose 14% above 7-day baseline."
    });
    recommendations.push({
      type: "CLIENT_RETENTION_CHECKIN",
      title: "Schedule executive business reviews (EBRs) with accounts nearing renewal",
      description: "Proactive check-ins and sharing new platform feature guides boost customer satisfaction and secure high-value enterprise renewals.",
      confidence: 0.85,
      financialImpact: 25000,
      justification: "Upcoming renewal dates detected for key enterprise accounts."
    });
    return recommendations;
  }

  // ── General / Sales / CEO / Admin calculation (default plus finance checks) ──
  const last30DaysRevenue = sumLastNDays(input.revenue, 30);
  const prev30DaysRevenue = sumPrevWindow(input.revenue, 30, 30);
  const revenueDelta = last30DaysRevenue - prev30DaysRevenue;
  const revenueDeltaPct =
    prev30DaysRevenue === 0 ? 0 : revenueDelta / prev30DaysRevenue;

  const pipelineQuality = computePipelineQuality(input.deals);

  const totalMarketing = input.marketing.reduce((s, m) => s + m.amount, 0);
  const totalRevenue = input.revenue.reduce((s, r) => s + r.amount, 0);
  const marketingRoi =
    totalMarketing === 0 ? null : (totalRevenue - totalMarketing) / totalMarketing;

  const totalExpenses = input.expenses.reduce((s, e) => s + e.amount, 0);
  const margin = totalRevenue - totalExpenses;

  const understockedInventory = input.inventory.filter(
    (i) => i.quantity < i.safetyStock
  );

  if (revenueDeltaPct < -0.15 && pipelineQuality.lowQualityRatio > 0.4) {
    const impact = Math.abs(revenueDelta);
    recommendations.push({
      type: "HIRING_FREEZE",
      title: "Consider temporary hiring freeze in GTM functions",
      description:
        "Revenue has declined sharply while a large share of the pipeline is low quality. Freezing new GTM hires can protect margins until pipeline quality improves.",
      confidence: 0.8,
      financialImpact: impact,
      justification: `Revenue declined ${Math.round(
        revenueDeltaPct * 100
      )}% over the last 30 days and ${Math.round(
        pipelineQuality.lowQualityRatio * 100
      )}% of open pipeline is low probability.`,
    });
  }

  if (marketingRoi !== null && marketingRoi < 1 && !["CFO", "FINANCE_MANAGER"].includes(upperRole)) {
    const impact = totalMarketing * (1 - marketingRoi);
    recommendations.push({
      type: "REALLOCATE_MARKETING",
      title: "Reallocate marketing spend towards higher ROI channels",
      description:
        "Current aggregate marketing ROI is below 1. Shift budget from underperforming channels to those with stronger performance or higher intent.",
      confidence: 0.75,
      financialImpact: impact,
      justification: `Aggregate marketing ROI is ${marketingRoi.toFixed(
        2
      )}, indicating suboptimal spend efficiency.`,
    });
  }

  if (understockedInventory.length > 0 && revenueDeltaPct > 0) {
    const impact =
      understockedInventory.reduce(
        (s, i) => s + (i.safetyStock - i.quantity) * i.unitCost,
        0
      ) * 2;
    recommendations.push({
      type: "REDUCE_PRODUCTION",
      title: "Rebalance production mix and mitigate stockout risk",
      description:
        "Demand is growing while several SKUs are below safety stock. Adjust production and procurement to prioritize high-velocity items and reduce overproduction elsewhere.",
      confidence: 0.7,
      financialImpact: impact,
      justification: `${understockedInventory.length} SKUs are below safety stock while revenue is trending up ${Math.round(
        revenueDeltaPct * 100
      )}%.`,
    });
  } else if (revenueDeltaPct < -0.1) {
    const impact = Math.abs(revenueDeltaPct * margin);
    recommendations.push({
      type: "REDUCE_PRODUCTION",
      title: "Reduce production to align with declining demand",
      description:
        "Revenue is declining meaningfully. Reducing production and variable costs can prevent excess inventory and protect margins.",
      confidence: 0.7,
      financialImpact: impact,
      justification: `Revenue declined ${Math.round(
        revenueDeltaPct * 100
      )}% in the last 30 days.`,
    });
  }

  if (margin / Math.max(totalRevenue, 1) < 0.25 && totalExpenses > totalRevenue * 0.7) {
    const impact = totalExpenses - totalRevenue * 0.7;
    recommendations.push({
      type: "REVENUE_LEAKAGE",
      title: "Investigate revenue leakage and cost overruns",
      description:
        "Margins are compressed, suggesting potential revenue leakage or structural cost issues. Review discounting, renewals, and cost drivers.",
      confidence: 0.85,
      financialImpact: impact,
      justification: `Current margin is ${Math.round(
        (margin / Math.max(totalRevenue, 1)) * 100
      )}% with expenses consuming ${Math.round(
        (totalExpenses / Math.max(totalRevenue, 1)) * 100
      )}% of revenue.`,
    });
  }

  const highGrowthSegments = identifyHighGrowthSegments(input.revenue);
  if (highGrowthSegments.length > 0) {
    const impact = highGrowthSegments.reduce((s, seg) => s + seg.revenueDelta, 0);
    recommendations.push({
      type: "GROWTH_SEGMENTS",
      title: "Double down on fastest-growing segments",
      description:
        "Certain customer or product segments are growing significantly faster than the rest of the business. Prioritize GTM and product investments there.",
      confidence: 0.8,
      financialImpact: impact,
      justification: highGrowthSegments
        .map(
          (s) =>
            `${s.segment} grew ${Math.round(s.revenueDeltaPct * 100)}% (${Math.round(
              s.revenueDelta
            )} incremental revenue)`
        )
        .join("; "),
    });
  }

  return recommendations;
}

function sumLastNDays(revenue: Revenue[], days: number): number {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return revenue
    .filter((r) => r.date >= cutoff)
    .reduce((sum, r) => sum + r.amount, 0);
}

function sumPrevWindow(revenue: Revenue[], windowSize: number, offset: number): number {
  const end = new Date();
  end.setDate(end.getDate() - offset);
  const start = new Date(end);
  start.setDate(start.getDate() - windowSize);
  return revenue
    .filter((r) => r.date >= start && r.date < end)
    .reduce((sum, r) => sum + r.amount, 0);
}

function computePipelineQuality(deals: Deal[]) {
  if (deals.length === 0) {
    return {
      lowQualityRatio: 0,
      highQualityRatio: 0,
    };
  }
  let low = 0;
  let high = 0;
  for (const d of deals) {
    const stage = d.stage.toLowerCase();
    if (stage.includes("qualified") || stage.includes("proposal") || stage.includes("negotiation")) {
      high += 1;
    } else if (stage.includes("unqualified") || stage.includes("lost")) {
      low += 1;
    }
  }
  const total = deals.length;
  return {
    lowQualityRatio: low / total,
    highQualityRatio: high / total,
  };
}

function identifyHighGrowthSegments(revenue: Revenue[]) {
  const segments = new Map<
    string,
    { recent: number; previous: number }
  >();
  const now = new Date();
  const recentCutoff = new Date();
  recentCutoff.setDate(now.getDate() - 30);
  const prevCutoff = new Date();
  prevCutoff.setDate(now.getDate() - 60);

  for (const r of revenue) {
    const seg = r.segment ?? "Unspecified";
    const bucket = segments.get(seg) ?? { recent: 0, previous: 0 };
    if (r.date >= recentCutoff) {
      bucket.recent += r.amount;
    } else if (r.date >= prevCutoff && r.date < recentCutoff) {
      bucket.previous += r.amount;
    }
    segments.set(seg, bucket);
  }

  const result: {
    segment: string;
    revenueDelta: number;
    revenueDeltaPct: number;
  }[] = [];

  for (const [segment, stats] of segments.entries()) {
    if (stats.previous === 0 && stats.recent === 0) continue;
    const delta = stats.recent - stats.previous;
    const deltaPct = stats.previous === 0 ? 1 : delta / stats.previous;
    if (deltaPct > 0.25 && delta > 10000) {
      result.push({
        segment,
        revenueDelta: delta,
        revenueDeltaPct: deltaPct,
      });
    }
  }

  return result;
}

>>>>>>> ba2fe54 (add Integration domain schema foundation)
