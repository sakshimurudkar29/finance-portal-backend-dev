import { prisma } from "../../lib/prisma";
<<<<<<< HEAD

const average = (values: Array<number | null>) => { const valid = values.filter((value): value is number => value !== null); return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : 0; };

export const monitoringService = {
  async getDriftMetrics(organizationId: string, days = 7) {
    const periodEnd = new Date(), periodStart = new Date(periodEnd.getTime() - days * 86_400_000), previousStart = new Date(periodStart.getTime() - days * 86_400_000);
    const [current, previous] = await Promise.all([
      prisma.aiEvaluationRun.findMany({ where: { organizationId, status: "COMPLETED", runDate: { gte: periodStart, lte: periodEnd } } }),
      prisma.aiEvaluationRun.findMany({ where: { organizationId, status: "COMPLETED", runDate: { gte: previousStart, lt: periodStart } } }),
    ]);
    const avgConfidence = average(current.map((run) => run.confidenceCalibration));
    const previousAvgConfidence = average(previous.map((run) => run.confidenceCalibration));
    const confidenceDrop = previousAvgConfidence ? (previousAvgConfidence - avgConfidence) / previousAvgConfidence : 0;
    const metric = await prisma.aiDriftMetric.create({ data: { organizationId, periodStart, periodEnd, avgConfidence, confidenceDrop, nbaExecutionRate: average(current.map((run) => run.nbaUsefulness)), unsupportedEvidenceRate: average(current.map((run) => run.unsupportedEvidenceRate)) } });
    if (confidenceDrop > 0.1 || (metric.unsupportedEvidenceRate ?? 0) > 0.1) await prisma.aiQualityAlert.create({ data: { organizationId, alertType: confidenceDrop > 0.1 ? "CONFIDENCE_DRIFT" : "UNSUPPORTED_EVIDENCE", severity: "HIGH", message: confidenceDrop > 0.1 ? "Average AI confidence dropped by more than 10% versus the prior period." : "Unsupported-evidence rate exceeds the acceptable threshold." } });
    return { metric, comparison: { currentRunCount: current.length, previousRunCount: previous.length, previousAvgConfidence, confidenceDropExceeded: confidenceDrop > 0.1 } };
  },
  async getQualityAlerts(organizationId: string) { return prisma.aiQualityAlert.findMany({ where: { organizationId, isResolved: false }, orderBy: { createdAt: "desc" } }); },
=======
import { logger } from "../../shared/logger";

export const monitoringService = {
  async getDriftMetrics(days: number = 7) {
    const periodStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const periodEnd = new Date();
    
    // In production, this would aggregate actual scores from production logs
    // For now, we return dummy/mocked metrics based on the schema
    const metric = await prisma.aiDriftMetric.create({
      data: {
        periodStart,
        periodEnd,
        avgConfidence: 0.82,
        confidenceDrop: 0.03, // 3% drop
        nbaExecutionRate: 0.45,
        unsupportedEvidenceRate: 0.02,
      }
    });

    return metric;
  },

  async getQualityAlerts() {
    return prisma.aiQualityAlert.findMany({
      where: { isResolved: false },
      orderBy: { createdAt: 'desc' }
    });
  },
  
  async resolveAlert(alertId: string) {
    return prisma.aiQualityAlert.update({
      where: { id: alertId },
      data: { isResolved: true, resolvedAt: new Date() }
    });
  }
>>>>>>> ba2fe54 (add Integration domain schema foundation)
};
