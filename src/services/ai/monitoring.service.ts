import { prisma } from "../../lib/prisma";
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
};
