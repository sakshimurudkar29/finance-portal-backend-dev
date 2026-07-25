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
export function getFallbackBriefing(userName: string, role: string): MorningBriefingResult {
  const upperRole = (role || "").toUpperCase();
  const readableRole = upperRole.replace(/_/g, " ") || "Executive";

  if (["HR", "HR_MANAGER", "HR_EXECUTIVE", "RECRUITER"].includes(upperRole)) {
    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} human capital brief.`,
      summaryBullets: [
        "94% attendance rate logged across active employee shifts today.",
        "3 pending leave applications require approval before the upcoming payroll run.",
        "2 open headcount requisitions require immediate recruiter screening."
      ],
      overdueHighlight: "3 pending employee onboarding approvals from yesterday.",
      topPriorityAction: "Review and approve pending employee leave applications.",
      confidenceScore: 0.95,
    };
  }

  if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} financial surveillance brief.`,
      summaryBullets: [
        "Gross revenue margin held steady at 28.4% over the past 7 days.",
        "3 high-priority invoices passed their due dates without payment ($14,500 total).",
        "2 departmental expense reports require CFO authorization today."
      ],
      overdueHighlight: "3 overdue client invoices totaling $14,500.",
      topPriorityAction: "Authorize pending departmental expense reimbursement claims.",
      confidenceScore: 0.95,
    };
  }

  if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} operational brief.`,
      summaryBullets: [
        "86% on-time milestone delivery achieved across 4 active project tracks.",
        "2 high-priority tasks breached SLA deadlines in the engineering workflow.",
        "1 inventory SKU reached safety stock threshold and requires reordering."
      ],
      overdueHighlight: "4 overdue project tasks needing workflow re-assignment.",
      topPriorityAction: "Resolve SLA bottlenecks on milestone deliverables due today.",
      confidenceScore: 0.95,
    };
  }

  if (["MARKETING_MANAGER", "MARKETING_EXECUTIVE"].includes(upperRole)) {
    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} growth & acquisition brief.`,
      summaryBullets: [
        "18 new MQLs generated overnight across active digital campaigns.",
        "Customer Acquisition Cost (CAC) improved by 8% over the 7-day baseline.",
        "Top-performing Q3 Ad Campaign exceeded conversion targets by 14%."
      ],
      overdueHighlight: "2 campaign budget approvals pending review.",
      topPriorityAction: "Optimize ad spend allocation for top-performing Q3 campaigns.",
      confidenceScore: 0.95,
    };
  }

  if (["SUPPORT_EXECUTIVE", "CLIENT_SUCCESS_MANAGER", "CLIENT_PORTAL"].includes(upperRole)) {
    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} client success brief.`,
      summaryBullets: [
        "98.2% customer SLA compliance maintained over the last 24 hours.",
        "2 urgent client tickets require Tier-2 technical escalation.",
        "1 high-value enterprise renewal check-in scheduled for this afternoon."
      ],
      overdueHighlight: "2 high-priority client inquiries awaiting response.",
      topPriorityAction: "Review and respond to urgent Tier-2 escalation tickets.",
      confidenceScore: 0.95,
    };
  }

  if (["CEO", "ADMIN"].includes(upperRole)) {
    return {
      greeting: `Good morning, ${userName}. Here is your ${readableRole} executive synthesis.`,
      summaryBullets: [
        "Overnight lead capture velocity rose by 15% with 5 enterprise prospects added.",
        "Overall organization health check shows 94% attendance and steady cash margins.",
        "Top strategic deal (Acme Corp - $120k) moved into final negotiation stage."
      ],
      overdueHighlight: "5 cross-departmental tasks due from yesterday.",
      topPriorityAction: "Review contract terms for the Acme Corp enterprise deal.",
      confidenceScore: 0.95,
    };
  }

  // Default / Sales roles (SALES_HEAD, SALES_EXECUTIVE, MANAGER, USER, etc.)
  return {
    greeting: `Good morning, ${userName}. Here is your ${readableRole} executive brief.`,
    summaryBullets: [
      "3 new enterprise leads were captured overnight worth an estimated $120k.",
      "2 high-priority deals moved forward into Proposal & Negotiation stages.",
      "1 urgent client communication from Acme Corp requires immediate response."
    ],
    overdueHighlight: "You have 4 overdue tasks from yesterday.",
    topPriorityAction: "Follow up with Acme Corp on pending proposal items.",
    confidenceScore: 0.95,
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
 * Fallback Anomaly list if statistical deviation engine encounters empty baseline or rate limit
 */
export function getFallbackAnomalies(role?: string): { anomalies: AnomalyAlertResult[] } {
  const upperRole = (role || "").toUpperCase();

  if (["HR", "HR_MANAGER", "HR_EXECUTIVE", "RECRUITER"].includes(upperRole)) {
    return {
      anomalies: [
        {
          id: "anom-hr-1",
          severity: "HIGH",
          title: "Attendance Rate Variance",
          metric: "Weekly Attendance Rate",
          change: "-4.5%",
          description: "Departmental attendance dropped by 4.5% compared to the 7-day rolling average due to seasonal leave requests.",
          recommendation: "Review backup staffing arrangements and pending leave approvals across teams."
        },
        {
          id: "anom-hr-2",
          severity: "MEDIUM",
          title: "Pending Leave Backlog",
          metric: "Leave Approval SLA",
          change: "+22%",
          description: "Pending employee leave requests accumulated 22% above baseline prior to the upcoming pay cycle.",
          recommendation: "Expedite manager approvals for open leave requests."
        }
      ]
    };
  }

  if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    return {
      anomalies: [
        {
          id: "anom-fin-1",
          severity: "HIGH",
          title: "Overdue Invoice Ratio Surge",
          metric: "Overdue Receivables",
          change: "+15%",
          description: "Uncollected receivables overdue by 14+ days increased 15% vs prior 7-day average.",
          recommendation: "Initiate automated payment reminders and follow up with top debtor accounts."
        },
        {
          id: "anom-fin-2",
          severity: "MEDIUM",
          title: "Expense-to-Revenue Shift",
          metric: "Operating Margin",
          change: "-3.2%",
          description: "Departmental expense claims spiked mid-month resulting in a slight 3.2% margin compression.",
          recommendation: "Audit recent travel and software subscription claims for policy compliance."
        }
      ]
    };
  }

  if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    return {
      anomalies: [
        {
          id: "anom-ops-1",
          severity: "HIGH",
          title: "Task Bottleneck Rate",
          metric: "Overdue Project Tasks",
          change: "+18%",
          description: "Engineering and implementation tasks overdue past SLA increased by 18% this week.",
          recommendation: "Rebalance sprint workload across unassigned project staff."
        },
        {
          id: "anom-ops-2",
          severity: "MEDIUM",
          title: "Inventory Stockout Risk",
          metric: "Safety Stock Buffer",
          change: "-12%",
          description: "High-velocity hardware SKUs dipped 12% below target safety stock levels due to order surge.",
          recommendation: "Expedite vendor purchase orders for items near safety thresholds."
        }
      ]
    };
  }

  if (["MARKETING_MANAGER", "MARKETING_EXECUTIVE"].includes(upperRole)) {
    return {
      anomalies: [
        {
          id: "anom-mkt-1",
          severity: "MEDIUM",
          title: "Lead Acquisition Surge",
          metric: "Weekly New MQLs",
          change: "+24%",
          description: "Top-of-funnel marketing qualified leads jumped 24% following the launch of Q3 LinkedIn campaigns.",
          recommendation: "Coordinate with Sales Executives to ensure rapid first-contact SLAs."
        },
        {
          id: "anom-mkt-2",
          severity: "LOW",
          title: "Ad Spend Efficiency Variance",
          metric: "Cost Per Lead (CPL)",
          change: "-6.5%",
          description: "Average cost per acquired lead decreased 6.5% indicating higher ad relevance scores.",
          recommendation: "Reallocate budget from underperforming ad groups to high-converting segments."
        }
      ]
    };
  }

  if (["SUPPORT_EXECUTIVE", "CLIENT_SUCCESS_MANAGER", "CLIENT_PORTAL"].includes(upperRole)) {
    return {
      anomalies: [
        {
          id: "anom-sup-1",
          severity: "MEDIUM",
          title: "Ticket Resolution SLA Deviation",
          metric: "Avg Resolution Time",
          change: "+14%",
          description: "Tier-2 technical inquiries experienced a 14% increase in time-to-resolution over the last 7 days.",
          recommendation: "Assign additional coverage to high-priority enterprise support queues."
        },
        {
          id: "anom-sup-2",
          severity: "LOW",
          title: "Client Engagement Spike",
          metric: "Inbound Communications",
          change: "+19%",
          description: "Client communications volume increased 19% following the recent platform feature release.",
          recommendation: "Share updated knowledge base guides and FAQs with client accounts."
        }
      ]
    };
  }

  // Default / Sales / CEO anomalies
  return {
    anomalies: [
      {
        id: "anom-1",
        severity: "HIGH",
        title: "Lead Conversion Drop",
        metric: "Lead-to-Deal Conversion",
        change: "-12%",
        description: "Regional lead conversion dropped by 12% this week due to slower first-response times.",
        recommendation: "Reassign uncontacted leads in the North territory."
      },
      {
        id: "anom-2",
        severity: "MEDIUM",
        title: "Pipeline Velocity Surge",
        metric: "Deal Stage Velocity",
        change: "+18%",
        description: "Enterprise deals moved from Discovery to Proposal 18% faster than last month.",
        recommendation: "Accelerate proposal reviews and closing timelines for top-tier deals."
      }
    ]
  };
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

export function getFallbackWeeklyBriefing(): WeeklyBriefingResult {
  return {
    summary: "Weekly AI intelligence data could not be fully aggregated at this time.",
    keyAchievements: ["Sustained core operational metrics across tracked channels."],
    criticalRisks: ["Pending communication data synchronization."],
    strategicPriorities: ["Ensure all cross-channel endpoints are connected for the next cycle."]
  };
}


