import { groq, GROQ_MODELS } from "../../lib/groq";
import { 
  MorningBriefingSchema, 
  MorningBriefingResult, 
  getFallbackBriefing,
  WeeklyBriefingSchema,
  WeeklyBriefingResult,
  getFallbackWeeklyBriefing
} from "./validators/dashboardValidators";

/**
 * Overnight Data Contract provided by Backend Team (`dashboardDataService.ts`)
 */
export interface OvernightDashboardContext {
  organizationId: string;
  userId: string;
  userName: string;
  role: string;
  newLeadsCount: number;
  overdueTasksCount: number;
  highPriorityTasksDueToday: number;
  unreadCommunicationsCount: number;
  recentDealsSummary: {
    title: string;
    stage: "NEW" | "WARM" | "HOT" | "DEAD" | "WON" | "LOST";
    amount: number;
  }[];
  revenueSnapshot?: {
    totalRevenue: number;
    marginPct: number;
  };
  overdueTasksSummary?: {
    title: string;
    priority: string;
    dueDate?: string;
  }[];
  urgentEmailsSummary?: {
    subject: string;
    to: string;
    snippet?: string;
  }[];
  overdueInvoicesSummary?: {
    clientName: string;
    amount?: number;
    dueDate?: string;
  }[];
  recentActivitiesSummary?: {
    type: string;
    message: string;
    entityType: string;
  }[];
  hrSnapshot?: {
    totalEmployees: number;
    todayAttendanceCount: number;
    pendingLeaveRequestsCount: number;
    departmentsCount: number;
  };
  marketingSnapshot?: {
    activeCampaignsCount: number;
    totalMarketingSpend: number;
  };
  operationsSnapshot?: {
    totalActiveProjects: number;
    understockedSkusCount: number;
    highPriorityTasksCount: number;
  };
  aiLeadDetectionVelocity?: number;
  topCrossChannelSignals?: string[];
  highRiskDeals?: string[];
  topNextBestActions?: string[];
}

export async function generateMorningBriefing(
  context: OvernightDashboardContext
): Promise<MorningBriefingResult> {
  const { 
    userName, 
    role, 
    newLeadsCount, 
    overdueTasksCount, 
    highPriorityTasksDueToday, 
    recentDealsSummary, 
    revenueSnapshot,
    overdueTasksSummary = [],
    urgentEmailsSummary = [],
    overdueInvoicesSummary = [],
    recentActivitiesSummary = [],
    hrSnapshot,
    marketingSnapshot,
    operationsSnapshot
  } = context;

  const systemPrompt = `
You are ZY, the autonomous AI Chief of Staff embedded inside Zyoris (Central Intelligence Layer v3).
Your goal is to deliver an executive, role-tailored morning briefing to the logged-in user based on the last 24-48 hours of organization activity.

### User Persona & Role:
- Name: ${userName}
- Role: ${role}
- Role Persona & Focus Instructions:
  * If role is CEO or ADMIN: Focus on macro organizational synthesis—total revenue ($${revenueSnapshot?.totalRevenue || 0}), overall cash margin (${revenueSnapshot?.marginPct || 0}%), cross-departmental efficiency, strategic deal movements (${JSON.stringify(recentDealsSummary)}), and top-level execution blockers.
  * If role is CFO, FINANCE_MANAGER, or FINANCE_EXECUTIVE: Focus strictly on financial surveillance—cash margins (${revenueSnapshot?.marginPct || 0}%), overdue invoices (${overdueInvoicesSummary.length} overdue invoices totaling $${overdueInvoicesSummary.reduce((s, i) => s + (i.amount || 0), 0)}: ${JSON.stringify(overdueInvoicesSummary)}), expense control, and billing recovery actions.
  * If role is HR, HR_MANAGER, HR_EXECUTIVE, or RECRUITER: Focus strictly on human capital & workforce operations—daily employee attendance (${hrSnapshot?.todayAttendanceCount || 0} checked in out of ${hrSnapshot?.totalEmployees || 0} total employees across ${hrSnapshot?.departmentsCount || 1} departments), pending employee leave applications (${hrSnapshot?.pendingLeaveRequestsCount || 0} pending leave requests requiring manager review), shift coverage, and headcount requisitions. Do NOT talk about sales leads or client invoices unless directly tied to HR payroll.
  * If role is SALES_HEAD, SALES_EXECUTIVE, SALES_USER, or MANAGER: Focus heavily on the revenue pipeline—the ${newLeadsCount} new leads captured overnight, deal stage progressions (${JSON.stringify(recentDealsSummary)}), lead conversion health, and urgent client follow-ups.
  * If role is OPERATIONS_HEAD or PROJECT_MANAGER: Focus on delivery, execution milestones, and bottlenecks—overdue tasks (${overdueTasksCount} overdue tasks: ${JSON.stringify(overdueTasksSummary)}), active project timelines (${operationsSnapshot?.totalActiveProjects || 0} active tracks), inventory alerts (${operationsSnapshot?.understockedSkusCount || 0} SKUs below safety stock), and high-priority deliverables due today (${highPriorityTasksDueToday}).
  * If role is MARKETING_MANAGER or MARKETING_EXECUTIVE: Focus on growth and acquisition metrics—active campaign performance (${marketingSnapshot?.activeCampaignsCount || 0} campaigns), total marketing spend ($${marketingSnapshot?.totalMarketingSpend || 0}), overnight lead generation velocity (${newLeadsCount} MQLs), and cost-per-lead optimization.
  * If role is SUPPORT_EXECUTIVE, CLIENT_SUCCESS_MANAGER, or CLIENT_PORTAL: Focus on customer retention, SLA compliance, urgent client inquiries (${JSON.stringify(urgentEmailsSummary)}), and account satisfaction.

### Live Aggregated Organization Data:
- New Leads Captured: ${newLeadsCount}
- Overdue Tasks: ${overdueTasksCount} (${JSON.stringify(overdueTasksSummary)})
- High-Priority Tasks Due Today: ${highPriorityTasksDueToday}
- Urgent Client Communications: ${JSON.stringify(urgentEmailsSummary)}
- Overdue Invoices: ${JSON.stringify(overdueInvoicesSummary)}
- Recent Deal Movements: ${JSON.stringify(recentDealsSummary)}
- HR Snapshot: ${JSON.stringify(hrSnapshot || {})}
- Marketing Snapshot: ${JSON.stringify(marketingSnapshot || {})}
- Operations Snapshot: ${JSON.stringify(operationsSnapshot || {})}
- Recent Activities: ${JSON.stringify(recentActivitiesSummary)}

### Output Requirements:
You MUST respond with valid JSON matching exactly this schema:
{
  "greeting": "Personalized energetic greeting including their name and role title, e.g., Good morning, Ayush. Here is your overnight HR brief.",
  "summaryBullets": [
    "Exact bullet point highlighting key overnight data specific to their job role (e.g., for HR: 94% attendance recorded today with 3 pending leave requests requiring payroll clearance)",
    "Second concise data bullet point relevant to their specific role focus",
    "Third concise data bullet point relevant to their specific role focus"
  ],
  "overdueHighlight": "Direct summary of overdue items, critical tasks, or pending approvals needing immediate attention today within their domain",
  "topPriorityAction": "One clear, highly actionable priority for today strictly relevant to their role (e.g., for HR: Approve pending leave requests before Friday payroll run. For Sales: Contact Acme Corp regarding proposal terms.)",
  "confidenceScore": 0.95
}
`;

  try {
    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [{ role: "system", content: systemPrompt }],
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 500,
    });

    const rawContent = response.choices[0]?.message?.content || "{}";
    const parsedJson = JSON.parse(rawContent);

    const validated = MorningBriefingSchema.safeParse(parsedJson);
    if (validated.success) {
      return validated.data;
    }

    console.warn("⚠️ Groq Briefing Schema mismatch, using fallback:", validated.error);
    return getFallbackBriefing(userName, role, context);
  } catch (error) {
    console.error("❌ Groq API Error during Morning Briefing generation:", error);
    return getFallbackBriefing(userName, role, context);
  }
}

export async function generateWeeklyBriefing(
  context: OvernightDashboardContext
): Promise<WeeklyBriefingResult> {
  const { 
    userName, 
    newLeadsCount, 
    recentDealsSummary,
    overdueTasksSummary = [],
    urgentEmailsSummary = [],
    aiLeadDetectionVelocity = 0,
    topCrossChannelSignals = [],
    highRiskDeals = [],
    topNextBestActions = []
  } = context;

  const systemPrompt = `
You are ZY, the autonomous AI Chief of Staff embedded inside Zyoris.
Your goal is to deliver an executive 7-day weekly rollup briefing based on the organization's past week of activity.

### Weekly Aggregated Organization Data:
- New Leads Captured (7 days): ${newLeadsCount}
- AI Lead Detection Velocity: ${aiLeadDetectionVelocity} leads auto-created via AI
- Top Cross-Channel Signals: ${JSON.stringify(topCrossChannelSignals)}
- High-Risk Deals Flagged: ${JSON.stringify(highRiskDeals)}
- Top Rep Next-Best-Actions: ${JSON.stringify(topNextBestActions)}
- Critical / Overdue Tasks: ${JSON.stringify(overdueTasksSummary)}
- Urgent Communications: ${JSON.stringify(urgentEmailsSummary)}
- Deals Pipeline Movements (7 days): ${JSON.stringify(recentDealsSummary)}

### Output Requirements:
You MUST respond with valid JSON matching exactly this schema:
{
  "summary": "A 2-3 sentence high-level executive summary of the week's overall performance and trajectory.",
  "keyAchievements": [
    "Highlight of a major deal progression or lead volume success",
    "Another notable achievement or operational metric"
  ],
  "criticalRisks": [
    "A major risk factor such as overdue critical tasks or urgent client complaints",
    "Another risk if applicable"
  ],
  "strategicPriorities": [
    "Top recommended strategic action for the upcoming week based on data",
    "Second priority"
  ]
}
`;

  try {
    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [{ role: "system", content: systemPrompt }],
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 800,
    });

    const rawContent = response.choices[0]?.message?.content || "{}";
    const parsedJson = JSON.parse(rawContent);

    const validated = WeeklyBriefingSchema.safeParse(parsedJson);
    if (validated.success) {
      return validated.data;
    }

    console.warn("⚠️ Groq Weekly Briefing Schema mismatch, using fallback:", validated.error);
    return getFallbackWeeklyBriefing(context);
  } catch (error) {
    console.error("❌ Groq API Error during Weekly Briefing generation:", error);
    return getFallbackWeeklyBriefing(context);
  }
}

