import { prisma } from "../../lib/prisma";
import { modelRouter } from "./core/modelRouter";
import { AnalysisType } from "@prisma/client";

export async function generateDynamicKPIs(sessionId: string, rows: any[], profile: any[], classification: string) {
  const sample = rows.slice(0, 5);
  const prompt = `You are an AI Business Intelligence Engine analyzing a ${classification} dataset.
Schema: ${JSON.stringify(profile.map(p => ({ name: p.name, type: p.type })))}
Sample data: ${JSON.stringify(sample)}

Determine the 4 most critical KPIs for this dataset based on its schema and category.
Calculate or estimate their values based on the sample or general logic.
Include a trend indicator, a percentage change, and a confidence score for each KPI.
Format as JSON:
{
  "kpis": [
    { 
      "title": "string", 
      "value": "string", 
      "description": "string",
      "trend": "up|down|flat",
      "changePercentage": 12.5,
      "confidenceScore": 95
    }
  ]
}`;

  const res = await modelRouter.routeCompletion<{ kpis: any[] }>({
    tier: "REASONING",
    userPrompt: prompt,
    jsonFormat: true
  });

  if (res.data?.kpis) {
    for (const kpi of res.data.kpis) {
      await prisma.generatedInsight.create({
        data: {
          sessionId,
          type: "KPI",
          title: kpi.title,
          description: kpi.description,
          value: kpi.value,
          metadata: {
            trend: kpi.trend || "flat",
            changePercentage: kpi.changePercentage || 0,
            confidenceScore: kpi.confidenceScore || 80
          }
        }
      });
    }
  }
}

export async function generateRecommendedCharts(sessionId: string, rows: any[], profile: any[], classification: string) {
  const sample = rows.slice(0, 10);
  const prompt = `Analyze this ${classification} dataset schema to recommend the top 4 charts.
Schema: ${JSON.stringify(profile.map(p => ({ name: p.name, type: p.type })))}

Recommend charts (bar, line, pie, donut, horizontal_bar). For each, specify the title, chartType, xAxis (the categorical/date column), and yAxis (the numeric column), and aggregation (sum, avg, count).
Provide small sample data points for visualization (max 5 points) based on the schema.
Format as JSON:
{
  "charts": [
    { "title": "string", "chartType": "string", "xAxis": "string", "yAxis": "string", "aggregation": "sum|avg|count", "data": [{"name": "string", "value": 123}] }
  ]
}`;

  const res = await modelRouter.routeCompletion<{ charts: any[] }>({
    tier: "REASONING",
    userPrompt: prompt,
    jsonFormat: true
  });

  if (res.data?.charts) {
    let rank = 1;
    for (const chart of res.data.charts) {
      await prisma.chartDefinition.create({
        data: {
          sessionId,
          title: chart.title,
          chartType: chart.chartType,
          xAxis: chart.xAxis,
          yAxis: chart.yAxis,
          aggregation: chart.aggregation,
          data: chart.data,
          rank: rank++
        }
      });
    }
  }
}

export async function generateAnomaliesAndCorrelations(sessionId: string, rows: any[], profile: any[], classification: string) {
  const sample = rows.slice(0, 20);
  const prompt = `Analyze this ${classification} dataset for anomalies and statistical correlations.
Schema: ${JSON.stringify(profile.map(p => ({ name: p.name, type: p.type, min: p.min, max: p.max, avg: p.average })))}
Sample data: ${JSON.stringify(sample)}

Return interesting anomalies (e.g., spikes, outlier records) and correlations (e.g., strong positive/negative relationships between columns).
Format as JSON:
{
  "anomalies": [
    { "title": "string", "description": "string", "impact": "HIGH|MEDIUM|LOW", "confidence": 95, "action": "string" }
  ],
  "correlations": [
    { "title": "string", "description": "string", "impact": "HIGH|MEDIUM|LOW", "confidence": 90 }
  ],
  "recommendations": [
    { "title": "string", "description": "string", "impact": "HIGH|MEDIUM|LOW", "confidence": 85, "expectedOutcome": "string", "action": "string" }
  ]
}`;

  const res = await modelRouter.routeCompletion<any>({
    tier: "REASONING",
    userPrompt: prompt,
    jsonFormat: true
  });

  const data = res.data;
  if (data) {
    const toCreate = [
      ...(data.anomalies || []).map((a: any) => ({ ...a, type: "ANOMALY" as AnalysisType })),
      ...(data.correlations || []).map((c: any) => ({ ...c, type: "CORRELATION" as AnalysisType })),
      ...(data.recommendations || []).map((r: any) => ({ ...r, type: "RECOMMENDATION" as AnalysisType }))
    ];

    for (const item of toCreate) {
      await prisma.generatedInsight.create({
        data: {
          sessionId,
          type: item.type,
          title: item.title,
          description: item.description,
          impact: item.impact,
          confidence: item.confidence,
          action: item.action,
          expectedOutcome: item.expectedOutcome
        }
      });
    }
  }
}

export async function generateForecasts(sessionId: string, rows: any[], profile: any[], classification: string) {
  const dateCols = profile.filter(p => p.type === "date");
  const numCols = profile.filter(p => p.type === "number");
  
  if (dateCols.length === 0 || numCols.length === 0) return; // Cannot forecast without time-series

  const prompt = `Analyze this ${classification} time-series data to provide a forecast.
Date columns: ${dateCols.map(c => c.name).join(", ")}
Numeric columns: ${numCols.map(c => c.name).join(", ")}
Provide a 30-day forecast for the most important numeric metric.
Format as JSON:
{
  "metricName": "string",
  "trendDirection": "UP|DOWN|STABLE",
  "explanation": "string",
  "confidence": 85,
  "forecastData": [
    { "date": "2024-01-01", "value": 100, "lowerBound": 90, "upperBound": 110 }
  ]
}`;

  const res = await modelRouter.routeCompletion<any>({
    tier: "REASONING",
    userPrompt: prompt,
    jsonFormat: true
  });

  if (res.data && res.data.metricName) {
    await prisma.forecastResult.create({
      data: {
        sessionId,
        metricName: res.data.metricName,
        horizonDays: 30,
        forecastData: res.data.forecastData || [],
        trendDirection: res.data.trendDirection,
        explanation: res.data.explanation,
        confidence: res.data.confidence
      }
    });
  }
}

export async function generateExecutiveSummary(sessionId: string) {
  // Fetch generated insights to summarize
  const insights = await prisma.generatedInsight.findMany({ where: { sessionId } });
  const kpis = insights.filter(i => i.type === "KPI").map(i => `${i.title}: ${i.value}`);
  const others = insights.filter(i => i.type !== "KPI").map(i => i.title);

  const prompt = `Write a comprehensive Executive AI Summary based on these findings:
KPIs: ${kpis.join(", ")}
Key Insights: ${others.join(", ")}

Your summary MUST strictly cover the following sections using actual dataset metrics:
1. Key Findings
2. Opportunities
3. Risks
4. Recommended Actions
5. Forecast Outlook

Format as JSON:
{
  "title": "Executive Summary",
  "description": "A well-structured multi-paragraph summary covering all required sections."
}`;

  const res = await modelRouter.routeCompletion<{ title: string, description: string }>({
    tier: "REASONING",
    userPrompt: prompt,
    jsonFormat: true
  });

  if (res.data) {
    await prisma.generatedInsight.create({
      data: {
        sessionId,
        type: "EXECUTIVE_SUMMARY",
        title: res.data.title,
        description: res.data.description
      }
    });
  }
}
