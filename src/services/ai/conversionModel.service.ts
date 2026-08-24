<<<<<<< HEAD
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";

const OUTCOME_THRESHOLD = 200;
const clamp = (value: number) => Math.max(0.01, Math.min(0.99, value));

async function train(jobId: string, organizationId: string) {
  try {
    await prisma.conversionModelTrainingJob.update({ where: { id: jobId }, data: { status: "RUNNING", startedAt: new Date() } });
    const [won, lost] = await Promise.all([prisma.lead.count({ where: { organizationId, status: "WON" } }), prisma.lead.count({ where: { organizationId, status: "LOST" } })]);
    const outcomeCount = won + lost;
    if (outcomeCount < OUTCOME_THRESHOLD) throw new Error(`At least ${OUTCOME_THRESHOLD} won/lost outcomes are required before training.`);
    await prisma.conversionModelTrainingJob.update({ where: { id: jobId }, data: { status: "COMPLETED", outcomeCount, completedAt: new Date(), metadata: { won, lost, baseConversionRate: won / outcomeCount } as Prisma.InputJsonValue } });
  } catch (error) { logger.error({ err: error, jobId }, "Conversion model training failed"); await prisma.conversionModelTrainingJob.update({ where: { id: jobId }, data: { status: "FAILED", completedAt: new Date(), errorMessage: error instanceof Error ? error.message : "Unknown training failure" } }); }
}

export const conversionModelService = {
  async getConversionProbability(organizationId: string, leadId: string) {
    const [lead, won, lost] = await Promise.all([
      prisma.lead.findFirst({ where: { id: leadId, organizationId }, include: { scoreSnapshots: { orderBy: { generatedAt: "desc" }, take: 1 } } }),
      prisma.lead.count({ where: { organizationId, status: "WON" } }), prisma.lead.count({ where: { organizationId, status: "LOST" } }),
    ]);
    if (!lead) throw new Error("Lead not found");
    const outcomeCount = won + lost;
    if (outcomeCount < OUTCOME_THRESHOLD) return { conversionProbability: null, status: "COLLECTING_DATA" as const, outcomeCount, requiredOutcomeCount: OUTCOME_THRESHOLD };
    const baseRate = won / outcomeCount;
    const intelligenceScore = lead.scoreSnapshots[0]?.totalScore ?? 50;
    const probability = clamp(baseRate * 0.55 + (intelligenceScore / 100) * 0.35 + (lead.status === "WARM" || lead.status === "HOT" ? 0.1 : 0));
    return { conversionProbability: Math.round(probability * 10_000) / 10_000, status: "READY" as const, outcomeCount, model: "deterministic-v1" };
  },
  async triggerRetraining(organizationId: string) {
    const outcomeCount = await prisma.lead.count({ where: { organizationId, status: { in: ["WON", "LOST"] } } });
    const job = await prisma.conversionModelTrainingJob.create({ data: { organizationId, outcomeCount } });
    setImmediate(() => void train(job.id, organizationId));
    return { jobId: job.id, status: job.status, outcomeCount, requiredOutcomeCount: OUTCOME_THRESHOLD };
  },
=======
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";

export const conversionModelService = {
  async getConversionProbability(leadId: string) {
    // Check if system has prerequisite 200 won/lost outcomes
    const wonLostCount = await prisma.lead.count({
      where: {
        status: { in: ['WON', 'LOST'] }
      }
    });

    if (wonLostCount < 200) {
      return { conversionProbability: null, status: "COLLECTING_DATA" };
    }

    // Passed threshold, return mock probability based on phase 6 ML logic
    // Normally this would query an external ML model or run heuristic logic
    const mockProbability = 0.85; 
    
    return { conversionProbability: mockProbability, status: "READY" };
  },

  async triggerRetraining() {
    logger.info("Triggering ML model retraining job...");
    // Mock retraining trigger
    return { success: true, message: "Model retraining triggered successfully." };
  }
>>>>>>> ba2fe54 (add Integration domain schema foundation)
};
