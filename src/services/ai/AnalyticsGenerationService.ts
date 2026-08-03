import { prisma } from "../../lib/prisma";
import { getActiveProvider } from "../aiProviderService";

export async function generateAnalyticsAndInsights(
  datasetId: string,
  schemaSummary: string[],
  parsedRows: any[],
  dataset: any
) {
  const provider = getActiveProvider();
  
  // Take up to 5 rows to prevent token limit issues
  const dataSample = parsedRows.slice(0, 5);

  const prompt = `
You are a world-class AI Business Intelligence Engine. 
A user (Designation: ${dataset.user.designation || "Business User"}) has uploaded a dataset for analysis.
Here is the schema of the uploaded data:
${schemaSummary.join("\n")}

Here is a sample of the data (first ${dataSample.length} rows):
${JSON.stringify(dataSample, null, 2)}

Your task is to analyze this dataset and return a structured JSON response. Do not include markdown, explanations, or any other text. Return ONLY a valid JSON object.
Keep strings concise. Limit charts to a maximum of 5 data points each.

Return JSON in EXACTLY this format:
{
  "kpis": [
    {
      "title": "string",
      "description": "string",
      "value": "string"
    }
  ],
  "anomalies": [
    {
      "title": "string",
      "description": "string",
      "impact": "HIGH" | "MEDIUM" | "LOW"
    }
  ],
  "recommendations": [
    {
      "title": "string",
      "description": "string",
      "impact": "HIGH" | "MEDIUM" | "LOW",
      "confidence": number // 0-100
    }
  ],
  "charts": [
    {
      "title": "string",
      "chartType": "bar" | "line" | "pie",
      "dataKey": "string (the key for the X axis, e.g. name, month, category)",
      "seriesKey": "string (the key for the Y axis, e.g. value, revenue)",
      "data": [
        { "name": "Category A", "value": 100 },
        { "name": "Category B", "value": 200 }
      ]
    }
  ]
}
`;

  try {
    const aiResponse = await provider.chat([{ role: "user", content: "Analyze this dataset" }], prompt);
    let cleaned = aiResponse.replace(/```json|```/gi, "").trim();
    
    // Robust parsing fallback
    let parsed: any = { kpis: [], anomalies: [], recommendations: [], charts: [] };
    
    try {
      if (!cleaned.endsWith("}")) {
        const lastBracket = cleaned.lastIndexOf("}");
        if (lastBracket > -1) {
          cleaned = cleaned.substring(0, lastBracket + 1);
        } else {
          cleaned += "}";
        }
      }
      parsed = JSON.parse(cleaned);
    } catch (parseError) {
      console.error("AI JSON Parse Error. Raw output was:", cleaned);
      parsed = {
        kpis: [{ title: "Rows Processed", value: dataset.rowCount?.toString() || "100+", description: "Total rows parsed successfully." }],
        anomalies: [{ title: "AI Analysis Truncated", description: "The dataset was too complex for a full AI analysis.", impact: "LOW" }],
        recommendations: [{ title: "Review Manually", description: "Use the raw data grid for manual inspection.", impact: "MEDIUM", confidence: 100 }],
        charts: []
      };
    }

    return parsed;
  } catch (error) {
    console.error("Fatal error in Analytics Generation:", error);
    throw new Error("Failed to generate analytics");
  }
}
