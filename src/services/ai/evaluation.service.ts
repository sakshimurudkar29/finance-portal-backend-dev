<<<<<<< HEAD
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { leadIntelligenceService, AiFailureObject } from "./leadIntelligence.service";
import { logger } from "../../shared/logger";

type GoldenExampleInput = { sourceText: string; sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"; expectedIntent?: string; expectedBudget?: string; expectedTimeline?: string; metadata?: Record<string, unknown> };
const isFailure = (value: unknown): value is AiFailureObject => Boolean(value && typeof value === "object" && (value as AiFailureObject).fallback);
const ratio = (numerator: number, denominator: number) => denominator ? Math.round(numerator / denominator * 10_000) / 10_000 : null;
const includes = (source: string, evidence?: string) => Boolean(evidence && source.toLowerCase().includes(evidence.toLowerCase()));

async function executeRun(runId: string, organizationId: string) {
  try {
    await prisma.aiEvaluationRun.update({ where: { id: runId }, data: { status: "RUNNING" } });
    const examples = await prisma.goldenDataset.findMany({ where: { organizationId } });
    let intentExpected = 0, intentPredicted = 0, intentCorrect = 0, timelineExpected = 0, timelineCorrect = 0, nbaUseful = 0, nbaTotal = 0, unsupported = 0, evidenced = 0, confidenceSum = 0, confidenceCorrectSum = 0;
    for (const example of examples) {
      const sourceType = example.sourceType as GoldenExampleInput["sourceType"];
      const [intent, timeline, nba] = await Promise.all([leadIntelligenceService.extractIntent(example.sourceText, sourceType), leadIntelligenceService.extractTimeline(example.sourceText, sourceType), leadIntelligenceService.generateNBA(example.sourceText, sourceType)]);
      if (example.expectedIntent) intentExpected++;
      if (!isFailure(intent)) { const correct = Boolean(example.expectedIntent && intent.level === example.expectedIntent); intentPredicted++; if (correct) intentCorrect++; evidenced++; confidenceSum += intent.confidence; confidenceCorrectSum += correct ? 1 : 0; if (!includes(example.sourceText, intent.evidence)) unsupported++; }
      if (example.expectedTimeline) timelineExpected++;
      if (!isFailure(timeline) && timeline) { const predicted = timeline.isoDate ?? timeline.relativePeriod ?? ""; const correct = Boolean(example.expectedTimeline && predicted.toLowerCase() === example.expectedTimeline.toLowerCase()); if (correct) timelineCorrect++; evidenced++; confidenceSum += timeline.confidence; confidenceCorrectSum += correct ? 1 : 0; if (!includes(example.sourceText, timeline.evidence)) unsupported++; }
      if (!isFailure(nba)) { const expectedAction = typeof (example.metadata as Record<string, unknown> | null)?.expectedNba === "string" ? String((example.metadata as Record<string, unknown>).expectedNba).toLowerCase() : null; const useful = expectedAction ? nba.actionType.toLowerCase() === expectedAction : nba.confidence >= 0.7 && includes(example.sourceText, nba.reason); nbaTotal++; if (useful) nbaUseful++; evidenced++; confidenceSum += nba.confidence; confidenceCorrectSum += useful ? 1 : 0; if (!includes(example.sourceText, nba.reason)) unsupported++; }
    }
    await prisma.aiEvaluationRun.update({ where: { id: runId }, data: { status: "COMPLETED", completedAt: new Date(), sampleCount: examples.length, intentPrecision: ratio(intentCorrect, intentPredicted), intentRecall: ratio(intentCorrect, intentExpected), timelineAccuracy: ratio(timelineCorrect, timelineExpected), nbaUsefulness: ratio(nbaUseful, nbaTotal), unsupportedEvidenceRate: ratio(unsupported, evidenced), confidenceCalibration: evidenced ? Math.round((1 - Math.abs(confidenceSum / evidenced - confidenceCorrectSum / evidenced)) * 10_000) / 10_000 : null, metadata: { targetThresholds: { intentPrecision: 0.8, intentRecall: 0.8, timelineAccuracy: 0.75, unsupportedEvidenceRate: 0.1 } } as Prisma.InputJsonValue } });
  } catch (error) { logger.error({ err: error, runId }, "AI evaluation run failed"); await prisma.aiEvaluationRun.update({ where: { id: runId }, data: { status: "FAILED", completedAt: new Date(), metadata: { error: error instanceof Error ? error.message : "Unknown evaluation failure" } } }); }
}

export const evaluationService = {
  async addGoldenDatasetExample(organizationId: string, data: GoldenExampleInput) { return prisma.goldenDataset.create({ data: { organizationId, ...data, metadata: data.metadata as Prisma.InputJsonValue | undefined } }); },
  async runEvaluationPipeline(organizationId: string) { const sampleCount = await prisma.goldenDataset.count({ where: { organizationId } }); if (!sampleCount) throw new Error("No golden dataset examples found for this organization."); const run = await prisma.aiEvaluationRun.create({ data: { organizationId, sampleCount } }); setImmediate(() => void executeRun(run.id, organizationId)); return { reportId: run.id, status: run.status, sampleCount }; },
  async getLatestResults(organizationId: string) { return prisma.aiEvaluationRun.findFirst({ where: { organizationId }, orderBy: { runDate: "desc" } }); },
=======
import { prisma } from "../../lib/prisma";
import { leadIntelligenceService } from "./leadIntelligence.service";
import { logger } from "../../shared/logger";

export const evaluationService = {
  async addGoldenDatasetExample(data: {
    sourceText: string;
    sourceType: string;
    expectedIntent?: string;
    expectedBudget?: string;
    expectedTimeline?: string;
    metadata?: any;
  }) {
    return prisma.goldenDataset.create({
      data,
    });
  },

  async runEvaluationPipeline() {
    logger.info("Starting AI evaluation pipeline...");
    const examples = await prisma.goldenDataset.findMany();
    
    if (examples.length === 0) {
      throw new Error("No golden dataset examples found.");
    }

    // Mock logic for evaluation process against golden dataset
    const precision = 0.85; 

    const run = await prisma.aiEvaluationRun.create({
      data: {
        intentPrecision: precision,
        intentRecall: 0.90,
        timelineAccuracy: 0.82,
        nbaUsefulness: 0.88,
        unsupportedEvidenceRate: 0.05,
        confidenceCalibration: 0.92,
      },
    });

    return run;
  },

  async getLatestResults() {
    return prisma.aiEvaluationRun.findFirst({
      orderBy: { runDate: "desc" },
    });
  }
>>>>>>> ba2fe54 (add Integration domain schema foundation)
};
