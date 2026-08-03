import { prisma } from "../../lib/prisma";
import { modelRouter } from "./core/modelRouter";
import {
  generateDynamicKPIs,
  generateRecommendedCharts,
  generateAnomaliesAndCorrelations,
  generateForecasts,
  generateExecutiveSummary,
} from "./aiGeneratorsService";

const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Main intelligence pipeline. Profiles the data, determines the schema classification,
 * and triggers all downstream AI generators.
 */
export async function runDatasetIntelligence(sessionId: string, parsedRows: any[], columns: string[]) {
  const updateProgress = (state: string) => 
    prisma.analysisSession.update({ where: { id: sessionId }, data: { progressState: state } }).catch(console.error);

  await updateProgress("Profiling Dataset");
  await prisma.analysisSession.update({
    where: { id: sessionId },
    data: { status: "PROCESSING" }
  });

  try {
    // 1. Data Profiling & Schema detection
    const { profile, datasetUpdates } = await profileData(parsedRows, columns);
    
    // Update dataset with column stats
    await prisma.dataset.update({
      where: { sessionId },
      data: {
        ...datasetUpdates,
        columns: {
          create: profile.map(p => ({
            name: p.name,
            type: p.type,
            min: p.min,
            max: p.max,
            average: p.average,
            median: p.median,
            stdDeviation: p.stdDeviation,
            nullCount: p.nullCount,
            distinctCount: p.distinctCount
          }))
        }
      }
    });

    await updateProgress("Classifying Schema");
    const classification = await classifySchema(profile);
    await prisma.dataset.update({
      where: { sessionId },
      data: { classification }
    });

    await updateProgress("Generating KPIs & Intelligence");
    
    // 3. Trigger all generators in parallel via allSettled
    const results = await Promise.allSettled([
      generateDynamicKPIs(sessionId, parsedRows, profile, classification),
      generateRecommendedCharts(sessionId, parsedRows, profile, classification),
      generateAnomaliesAndCorrelations(sessionId, parsedRows, profile, classification),
      generateForecasts(sessionId, parsedRows, profile, classification),
    ]);

    // Fallback logic for Anomalies/Intelligence Feed
    if (results[2].status === 'rejected') {
      console.warn(`AI Intelligence failed for session ${sessionId}, falling back to statistical generation.`);
      await generateFallbackIntelligence(sessionId, profile);
    }

    await updateProgress("Drafting Executive Summary");
    await generateExecutiveSummary(sessionId);

    // 5. Mark as COMPLETED
    await prisma.analysisSession.update({
      where: { id: sessionId },
      data: { status: "COMPLETED", progressState: "Ready" }
    });

  } catch (error: any) {
    console.error(`Intelligence generation failed for session ${sessionId}:`, error);
    await prisma.analysisSession.update({
      where: { id: sessionId },
      data: { status: "FAILED", errorMessage: error.message, progressState: "Failed" }
    });
  }
}

async function profileData(rows: any[], columns: string[]) {
  let numericCols = 0;
  let categoricalCols = 0;
  let dateCols = 0;
  let textCols = 0;
  let totalMissing = 0;
  const profile = [];

  for (const col of columns) {
    // Yield to event loop for each column to prevent blocking on massive datasets
    await yieldToEventLoop();

    let type = "string";
    const values = [];
    let nullCount = 0;
    
    for (let i = 0; i < rows.length; i++) {
      const v = rows[i][col];
      if (v === null || v === undefined || v === "") {
        nullCount++;
      } else {
        values.push(v);
      }
    }
    
    totalMissing += nullCount;
    const distinctCount = new Set(values).size;

    let isNumeric = values.length > 0 && values.every(v => !isNaN(Number(v)));
    let isDate = values.length > 0 && values.every(v => !isNaN(Date.parse(v)));

    if (isNumeric) {
      type = "number";
      numericCols++;
    } else if (isDate) {
      type = "date";
      dateCols++;
    } else if (distinctCount < values.length * 0.2) {
      type = "categorical";
      categoricalCols++;
    } else {
      type = "string";
      textCols++;
    }

    let min = null;
    let max = null;
    let average = null;
    let median = null;
    let stdDeviation = null;

    if (type === "number") {
      const numValues = values.map(Number).sort((a, b) => a - b);
      min = numValues[0];
      max = numValues[numValues.length - 1];
      const sum = numValues.reduce((a, b) => a + b, 0);
      average = sum / numValues.length;
      median = numValues[Math.floor(numValues.length / 2)];
      const variance = numValues.reduce((a, b) => a + Math.pow(b - average!, 2), 0) / numValues.length;
      stdDeviation = Math.sqrt(variance);
    }

    profile.push({ name: col, type, nullCount, distinctCount, min, max, average, median, stdDeviation });
  }

  const qualityScore = rows.length > 0 && columns.length > 0 
    ? Math.max(0, 100 - (totalMissing / (rows.length * columns.length)) * 100)
    : 0;

  return {
    profile,
    datasetUpdates: {
      numericCols,
      categoricalCols,
      dateCols,
      textCols,
      missingValues: totalMissing,
      qualityScore
    }
  };
}

async function generateFallbackIntelligence(sessionId: string, profile: any[]) {
  // Generate statistical fallbacks for the intelligence feed
  const numericProfiles = profile.filter(p => p.type === "number" && p.stdDeviation !== null);
  
  if (numericProfiles.length > 0) {
    const highestVariance = numericProfiles.sort((a, b) => (b.stdDeviation || 0) - (a.stdDeviation || 0))[0];
    await prisma.generatedInsight.create({
      data: {
        sessionId,
        type: "ANOMALY",
        title: `High Variance in ${highestVariance.name}`,
        description: `The column ${highestVariance.name} exhibits significant statistical variance (StdDev: ${highestVariance.stdDeviation?.toFixed(2)}), suggesting potential outliers or highly fluctuating values that warrant closer inspection.`,
        impact: "MEDIUM",
        confidence: 90
      }
    });
  }

  const categoricalProfiles = profile.filter(p => p.type === "categorical");
  if (categoricalProfiles.length > 0) {
    const highlyCategorical = categoricalProfiles.sort((a, b) => (a.distinctCount || 0) - (b.distinctCount || 0))[0];
    await prisma.generatedInsight.create({
      data: {
        sessionId,
        type: "RECOMMENDATION",
        title: `Segment by ${highlyCategorical.name}`,
        description: `With only ${highlyCategorical.distinctCount} distinct values, ${highlyCategorical.name} is an excellent candidate for data segmentation or cohort analysis to uncover hidden trends.`,
        impact: "LOW",
        confidence: 100
      }
    });
  }
}

async function classifySchema(profile: any[]) {
  const schemaSummary = profile.map(p => `${p.name} (${p.type})`).join("\n");
  const prompt = `Based on the following columns, classify this dataset into ONE of these categories:
Sales, Marketing, Finance, HR, Inventory, CRM, Support, Custom.

Columns:
${schemaSummary}

Return ONLY the category name in valid JSON format:
{ "classification": "Category" }`;

  const result = await modelRouter.routeCompletion<{ classification: string }>({
    tier: "FAST",
    userPrompt: prompt,
    jsonFormat: true,
  });

  return result.data?.classification || "Custom";
}
