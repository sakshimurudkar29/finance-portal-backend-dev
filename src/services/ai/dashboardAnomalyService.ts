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
  comparisons: MetricBaselineComparison[]
): Promise<{ anomalies: AnomalyAlertResult[] }> {
  if (!comparisons || comparisons.length === 0) {
    return getFallbackAnomalies();
  }

  const prompt = `
You are ZY, the proactive real-time anomaly detection engine inside Zyoris.
Analyze the following 7-day metric comparisons against previous 7-day baselines across leads, conversion velocity, task completion rate, and revenue margin.
Identify significant deviations (+/- >10% variance or notable shifts).

### Input Metric Comparisons:
${JSON.stringify(comparisons, null, 2)}

### Output Requirements:
For every metric where variance is notable or requires executive attention, generate a dynamic visual anomaly/alert card.
If there are notable trends, create 2 clear cards (e.g., Lead-to-Deal Conversion drop and Deal Stage Velocity / Pipeline velocity surge).
You MUST respond with valid JSON matching exactly this format:
{
  "anomalies": [
    {
      "id": "anom-1",
      "severity": "HIGH", // use HIGH for negative conversion/lead drops, MEDIUM for velocity surges/positive trends, LOW for minor variance
      "title": "Short punchy card title (e.g., Lead Conversion Drop or Pipeline Velocity Surge)",
      "metric": "Name of metric (e.g., Lead-to-Deal Conversion or Deal Stage Velocity)",
      "change": "Formatted change percentage with sign (e.g., -12% or +18%)",
      "description": "Clear 1-sentence explanation of the metric change and root cause (e.g., Regional lead conversion dropped by 12% this week due to slower first-response times.)",
      "recommendation": "Exact actionable next step (e.g., Reassign uncontacted leads in the North territory.)"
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

    return getFallbackAnomalies();
  } catch (error) {
    console.error("❌ Groq API Error during Anomaly detection:", error);
    return getFallbackAnomalies();
  }
}

