import { groq, GROQ_MODELS } from "../../lib/groq";
import { 
  MorningBriefingSchema, 
  MorningBriefingResult, 
  getFallbackBriefing 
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
    recentActivitiesSummary = []
  } = context;

  const systemPrompt = `
You are ZY, the autonomous AI Chief of Staff embedded inside Zyoris (Central Intelligence Layer v3).
Your goal is to deliver an executive, role-tailored morning briefing to the logged-in user based on the last 24-48 hours of organization activity.

### User Persona & Role:
- Name: ${userName}
- Role: ${role}
- Role Focus Rules:
  * If role is CEO or ADMIN: Focus on macro revenue (${revenueSnapshot?.totalRevenue || 0}), strategic deals, overall lead capture velocity (${newLeadsCount} new leads), and overarching organization efficiency.
  * If role is CFO or FINANCE_MANAGER: Focus strictly on cash margins (${revenueSnapshot?.marginPct || 0}%), overdue invoices (${overdueInvoicesSummary.length} overdue invoices: ${JSON.stringify(overdueInvoicesSummary)}), billing risks, and expense controls.
  * If role is SALES_HEAD or SALES_EXECUTIVE or MANAGER: Focus heavily on the ${newLeadsCount} new leads captured overnight, deal stage moves (${JSON.stringify(recentDealsSummary)}), and lead conversion health.
  * If role is OPERATIONS_HEAD or PROJECT_MANAGER: Focus on task bottlenecks (${overdueTasksCount} overdue tasks: ${JSON.stringify(overdueTasksSummary)}), operational timeline activities, and high-priority deliverables due today.

### Live 24-48 Hour Aggregated Data:
- New Leads Captured: ${newLeadsCount}
- Overdue Tasks: ${overdueTasksCount} (${JSON.stringify(overdueTasksSummary)})
- High-Priority Tasks Due Today: ${highPriorityTasksDueToday}
- Urgent / Recent Client Communications: ${JSON.stringify(urgentEmailsSummary)}
- Overdue Invoices: ${JSON.stringify(overdueInvoicesSummary)}
- Recent Deal Movements: ${JSON.stringify(recentDealsSummary)}
- Recent Timeline Activities: ${JSON.stringify(recentActivitiesSummary)}

### Output Requirements:
You MUST respond with valid JSON matching exactly this schema:
{
  "greeting": "Personalized energetic greeting including their name and role title, e.g., Good morning, Ayush. Here is your overnight executive brief.",
  "summaryBullets": [
    "Exact bullet point highlighting key overnight data specific to their role (e.g. 3 new enterprise leads were captured overnight worth an estimated $120k, or 2 high-priority invoices passed their due dates without payment, or 1 urgent client email requires response)",
    "Second concise data bullet point relevant to their focus",
    "Third concise data bullet point relevant to their focus"
  ],
  "overdueHighlight": "Direct summary of overdue items or critical tasks needing immediate attention today",
  "topPriorityAction": "One clear, highly actionable recommendation for today (e.g., Review the Acme Corp contract proposal.)",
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

    // Validate against Zod schema to ensure exact structure compliance
    const validated = MorningBriefingSchema.safeParse(parsedJson);
    if (validated.success) {
      return validated.data;
    }

    console.warn("⚠️ Groq Briefing Schema mismatch, using fallback:", validated.error);
    return getFallbackBriefing(userName, role);
  } catch (error) {
    console.error("❌ Groq API Error during Morning Briefing generation:", error);
    return getFallbackBriefing(userName, role);
  }
}

