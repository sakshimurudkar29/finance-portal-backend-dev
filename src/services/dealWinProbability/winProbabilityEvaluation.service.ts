import { prisma } from "../../lib/prisma";
import { AuditEventService } from "../auditEvent.service";
import { CalibrationEvaluationResult, CalibrationBucket } from "./types";

export class WinProbabilityEvaluationService {
  /**
   * Internal evaluation & calibration hook.
   * Compares historical prediction snapshots against actual deal outcomes.
   * Computes Brier score, calibration error, and actual vs predicted win rates.
   */
  public static async evaluateModel(
    organizationId: string,
    modelVersion: string = "1.0.0",
    options?: { asOfDate?: Date; userId?: string }
  ): Promise<CalibrationEvaluationResult & { id?: string }> {
    const asOfDate = options?.asOfDate || new Date();

    // 1. Fetch prediction snapshots joined with closed deal outcomes
    const snapshots = await prisma.dealWinProbabilitySnapshot.findMany({
      where: {
        organizationId,
        modelVersion,
        deal: {
          stage: {
            in: ["WON", "LOST", "DEAD"] as any,
          },
        },
      },
      include: {
        deal: {
          select: {
            id: true,
            stage: true,
            amount: true,
            closeDate: true,
          },
        },
      },
      orderBy: {
        predictionTimestamp: "desc",
      },
    });

    // Deduplicate: Keep the latest prediction snapshot per deal
    const seenDeals = new Set<string>();
    const evaluatedPairs: Array<{ predictedP: number; actualOutcome: number }> = [];

    for (const snap of snapshots) {
      if (!seenDeals.has(snap.dealId) && snap.deal) {
        seenDeals.add(snap.dealId);
        const predictedP = Math.max(0, Math.min(1, snap.probability / 100));
        const actualOutcome = snap.deal.stage === "WON" ? 1 : 0;
        evaluatedPairs.push({ predictedP, actualOutcome });
      }
    }

    const sampleSize = evaluatedPairs.length;

    if (sampleSize === 0) {
      const emptyResult: CalibrationEvaluationResult = {
        sampleSize: 0,
        actualWinRate: 0,
        predictedWinRate: 0,
        brierScore: 0,
        calibrationError: 0,
        modelVersion,
        evaluatedAt: asOfDate,
        buckets: [],
      };
      return emptyResult;
    }

    // 2. Compute calibration metrics
    const sumActual = evaluatedPairs.reduce((sum, p) => sum + p.actualOutcome, 0);
    const sumPredicted = evaluatedPairs.reduce((sum, p) => sum + p.predictedP, 0);
    const actualWinRate = Math.round((sumActual / sampleSize) * 1000) / 1000;
    const predictedWinRate = Math.round((sumPredicted / sampleSize) * 1000) / 1000;

    // Brier Score = (1/N) * sum((predictedP - actualOutcome)^2)
    const sumSquaredError = evaluatedPairs.reduce(
      (sum, p) => sum + Math.pow(p.predictedP - p.actualOutcome, 2),
      0
    );
    const brierScore = Math.round((sumSquaredError / sampleSize) * 10000) / 10000;

    // Calibration Error = |mean(predicted) - mean(actual)|
    const calibrationError = Math.round(Math.abs(predictedWinRate - actualWinRate) * 10000) / 10000;

    // 3. Bucket predictions into 5 calibration bins: [0-0.2), [0.2-0.4), [0.4-0.6), [0.6-0.8), [0.8-1.0]
    const binDefinitions = [
      { min: 0.0, max: 0.2, label: "0.0-0.2" },
      { min: 0.2, max: 0.4, label: "0.2-0.4" },
      { min: 0.4, max: 0.6, label: "0.4-0.6" },
      { min: 0.6, max: 0.8, label: "0.6-0.8" },
      { min: 0.8, max: 1.01, label: "0.8-1.0" },
    ];

    const buckets: CalibrationBucket[] = binDefinitions.map((binDef) => {
      const items = evaluatedPairs.filter(
        (p) => p.predictedP >= binDef.min && p.predictedP < binDef.max
      );
      if (items.length === 0) {
        return {
          bin: binDef.label,
          sampleCount: 0,
          meanPredicted: (binDef.min + Math.min(1.0, binDef.max)) / 2,
          actualWinRate: 0,
        };
      }
      const meanPred = items.reduce((s, i) => s + i.predictedP, 0) / items.length;
      const actRate = items.reduce((s, i) => s + i.actualOutcome, 0) / items.length;
      return {
        bin: binDef.label,
        sampleCount: items.length,
        meanPredicted: Math.round(meanPred * 1000) / 1000,
        actualWinRate: Math.round(actRate * 1000) / 1000,
      };
    });

    const result: CalibrationEvaluationResult = {
      sampleSize,
      actualWinRate,
      predictedWinRate,
      brierScore,
      calibrationError,
      modelVersion,
      evaluatedAt: asOfDate,
      buckets,
    };

    // 4. Persist evaluation record
    const record = await prisma.dealPredictionEvaluation.create({
      data: {
        organizationId,
        modelVersion,
        sampleSize,
        actualWinRate,
        predictedWinRate,
        brierScore,
        calibrationError,
        metrics: { buckets } as any,
        evaluatedAt: asOfDate,
      },
    });

    // 5. Audit the evaluation
    await AuditEventService.record({
      organizationId,
      userId: options?.userId,
      action: "MODEL_PREDICTION_EVALUATED",
      entityType: "DealPredictionEvaluation",
      entityId: record.id,
      details: {
        modelVersion,
        sampleSize,
        actualWinRate,
        predictedWinRate,
        brierScore,
        calibrationError,
      },
    });

    return {
      ...result,
      id: record.id,
    };
  }
}
