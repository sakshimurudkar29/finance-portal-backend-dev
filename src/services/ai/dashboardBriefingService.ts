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
}

export async function generateMorningBriefing(
  context: OvernightDashboardContext
): Promise<MorningBriefingResult> {
  const { userName, role, newLeadsCount, overdueTasksCount, highPriorityTasksDueToday, recentDealsSummary, revenueSnapshot } = context;

  const systemPrompt = `
You are ZY, the autonomous AI Chief of Staff embedded inside Zyoris (Central Intelligence Layer v3).
Your goal is to deliver an executive, role-tailored morning briefing to the logged-in user.

### User Persona & Role:
- Name: ${userName}
- Role: ${role}
- Role Focus Rules:
  * If role is CEO: Focus on macro revenue, strategic deals, and overarching organization efficiency.
  * If role is CFO: Focus strictly on cash margins (${revenueSnapshot?.marginPct || 0}%), billing risks, and expense controls.
  * If role is SALES_HEAD: Focus heavily on the ${newLeadsCount} new leads and pipeline stage velocity (${JSON.stringify(recentDealsSummary)}).
  * If role is OPERATIONS: Focus on task bottlenecks (${overdueTasksCount} overdue) and operational execution.

### Live 24-Hour Metrics:
- New Leads Captured: ${newLeadsCount}
- Overdue Tasks: ${overdueTasksCount}
- High-Priority Tasks Due Today: ${highPriorityTasksDueToday}
- Recent Deal Movements: ${JSON.stringify(recentDealsSummary)}

### Output Requirements:
You MUST respond with valid JSON matching exactly this schema:
{
  "greeting": "Personalized energetic greeting including their name and role title",
  "summaryBullets": ["Bullet 1 with exact data point", "Bullet 2 with exact data point", "Bullet 3"],
  "overdueHighlight": "Summary of overdue tasks or encouraging note if 0",
  "topPriorityAction": "One clear, highly actionable recommendation for today"
}
`;

  try {
    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [{ role: "system", content: systemPrompt }],
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 450,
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
