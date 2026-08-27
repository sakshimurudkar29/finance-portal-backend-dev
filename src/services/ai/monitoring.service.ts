import { prisma } from "../../lib/prisma";

const average = (values: Array<number | null>) => {
  const valid = values.filter((value): value is number => value !== null);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : 0;
};

export const monitoringService = {
  async getDriftMetrics(organizationId: string, days = 7) {
    const periodEnd = new Date();
    const periodStart = new Date(periodEnd.getTime() - days * 86_400_000);
    const previousStart = new Date(periodStart.getTime() - days * 86_400_000);

    const [current, previous] = await Promise.all([
      prisma.aiEvaluationRun.findMany({
        where: { organizationId, status: "COMPLETED", runDate: { gte: periodStart, lte: periodEnd } },
      }),
      prisma.aiEvaluationRun.findMany({
        where: { organizationId, status: "COMPLETED", runDate: { gte: previousStart, lt: periodStart } },
      }),
    ]);

    const avgConfidence = average(current.map((run) => run.confidenceCalibration));
    const previousAvgConfidence = average(previous.map((run) => run.confidenceCalibration));
    const confidenceDrop = previousAvgConfidence ? (previousAvgConfidence - avgConfidence) / previousAvgConfidence : 0;

    const metric = await prisma.aiDriftMetric.create({
      data: {
        organizationId,
        periodStart,
        periodEnd,
        avgConfidence,
        confidenceDrop,
        nbaExecutionRate: average(current.map((run) => run.nbaUsefulness)),
        unsupportedEvidenceRate: average(current.map((run) => run.unsupportedEvidenceRate)),
      },
    });

    if (confidenceDrop > 0.1 || (metric.unsupportedEvidenceRate ?? 0) > 0.1) {
      await prisma.aiQualityAlert.create({
        data: {
          organizationId,
          alertType: confidenceDrop > 0.1 ? "CONFIDENCE_DRIFT" : "UNSUPPORTED_EVIDENCE",
          severity: "HIGH",
          message:
            confidenceDrop > 0.1
              ? "Average AI confidence dropped by more than 10% versus the prior period."
              : "Unsupported-evidence rate exceeds the acceptable threshold.",
        },
      });
    }

    return {
      metric,
      comparison: {
        currentRunCount: current.length,
        previousRunCount: previous.length,
        previousAvgConfidence,
        confidenceDropExceeded: confidenceDrop > 0.1,
      },
    };
  },

  async getQualityAlerts(organizationId: string) {
    return prisma.aiQualityAlert.findMany({
      where: { organizationId, isResolved: false },
      orderBy: { createdAt: "desc" },
    });
  },

  async resolveAlert(alertId: string) {
    return prisma.aiQualityAlert.update({
      where: { id: alertId },
      data: { isResolved: true, resolvedAt: new Date() },
    });
  },
};
