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
  unit: string; // e.g. "%", "leads", "$"
}

export async function generateDashboardAnomalies(
  comparisons: MetricBaselineComparison[]
): Promise<{ anomalies: AnomalyAlertResult[] }> {
  if (!comparisons || comparisons.length === 0) {
    return getFallbackAnomalies();
  }

  const prompt = `
You are ZY, the real-time anomaly detection engine inside Zyoris.
Analyze the following 7-day metric comparisons and identify significant statistical deviations (+/- >10% variance).

### Input Metric Data:
${JSON.stringify(comparisons, null, 2)}

### Output Requirements:
For every metric where variance is notable, generate a structured anomaly card.
You MUST respond with valid JSON matching exactly this format:
{
  "anomalies": [
    {
      "id": "anom-unique-string",
      "severity": "HIGH" (if variance > 20% negative or urgent) | "MEDIUM" | "LOW",
      "title": "Short punchy card title (e.g., Lead Conversion Drop)",
      "metric": "Name of metric",
      "change": "Formatted change percentage (e.g., -12% or +18%)",
      "description": "Clear 1-sentence business explanation of what happened and why it matters.",
      "recommendation": "Exact action the user should click or take right now."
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
      max_tokens: 500,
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
