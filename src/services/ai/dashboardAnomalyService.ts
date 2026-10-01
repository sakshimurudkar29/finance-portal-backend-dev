import { groq, GROQ_MODELS } from "../../lib/groq";
import { 
  AnomalyListSchema, 
  AnomalyAlertResult, 
  getFallbackAnomalies 
} from "./validators/dashboardValidators";

export interface MetricBaselineComparison {
  metricName: string;
  currentValue: number;
  baseline7DayAvg: number;
  unit: string; // e.g. "%", "leads", "$", "days"
}

export async function generateDashboardAnomalies(
  comparisons: MetricBaselineComparison[],
  role?: string
): Promise<{ anomalies: AnomalyAlertResult[] }> {
  if (!comparisons || comparisons.length === 0) {
    return getFallbackAnomalies(role, comparisons);
  }

  const readableRole = (role || "Executive").replace(/_/g, " ");

  const prompt = `
You are ZY, the proactive real-time anomaly detection engine inside Zyoris.
Your current user holds the role of: ${readableRole} (${role || "GENERAL"}).

Analyze the following 7-day metric comparisons against previous 7-day baselines specifically from the perspective of a ${readableRole}.
Identify significant deviations (+/- >10% variance or notable shifts) and generate domain-expert proactive alerts.

### Input Metric Comparisons:
${JSON.stringify(comparisons, null, 2)}

### Role & Domain Guidelines:
- If user is HR / HR_MANAGER: Focus cards on attendance rate drops, pending leave bottlenecks, or employee task velocity. Use HR domain terminology.
- If user is CFO / FINANCE_MANAGER: Focus cards on revenue margin shifts, overdue invoice ratios, or expense-to-revenue compression.
- If user is OPERATIONS_HEAD / PROJECT_MANAGER: Focus cards on task SLA bottlenecks, on-time deliverable ratios, or inventory safety stockout risks.
- If user is MARKETING_MANAGER: Focus cards on MQL acquisition velocity, cost per lead (CPL), and campaign spend efficiency.
- If user is SUPPORT_EXECUTIVE: Focus cards on ticket resolution SLA variance and inbound communication spikes.
- If user is SALES_HEAD / CEO / ADMIN: Focus cards on lead-to-deal conversion velocity, deal stage progression, and overall revenue margin trends.

### Output Requirements:
Create 2 clear, dynamic visual anomaly/alert cards highlighting the top deviations.
You MUST respond with valid JSON matching exactly this format:
{
  "anomalies": [
    {
      "id": "anom-1",
      "severity": "HIGH", // use HIGH for negative drops or urgent bottlenecks, MEDIUM for velocity surges/notable shifts, LOW for minor variance
      "title": "Short punchy domain-specific title (e.g., Attendance Rate Drop, Overdue Invoice Surge, Lead Conversion Drop)",
      "metric": "Name of input metric analyzed (e.g., Weekly Attendance Rate or Overdue Receivables)",
      "change": "Formatted change percentage with sign (e.g., -4.5% or +18%)",
      "description": "Clear 1-sentence explanation of the metric change from the perspective of a ${readableRole}.",
      "recommendation": "Exact actionable next step specific to their role (e.g., Review backup staffing arrangements or Reassign uncontacted leads.)"
    }
  ]
}
`;

  try {
    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.FAST,
      messages: [{ role: "system", content: prompt }],
      response_format: { type: "json_object" },
      temperature: 0.2,
      max_tokens: 600,
    });

    const rawContent = response.choices[0]?.message?.content || "{}";
    const parsedJson = JSON.parse(rawContent);

    const validated = AnomalyListSchema.safeParse(parsedJson);
    if (validated.success && validated.data.anomalies.length > 0) {
      return validated.data;
    }

    return getFallbackAnomalies(role, comparisons);
  } catch (error) {
    console.error("❌ Groq API Error during Anomaly detection:", error);
    return getFallbackAnomalies(role, comparisons);
  }
}

