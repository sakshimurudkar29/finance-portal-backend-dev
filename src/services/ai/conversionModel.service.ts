import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";

export const conversionModelService = {
  async getConversionProbability(organizationId: string, leadId: string) {
    // Check if system has prerequisite 200 won/lost outcomes for this org
    const wonLostCount = await prisma.lead.count({
      where: {
        organizationId,
        status: { in: ["WON", "LOST"] },
      },
    });

    if (wonLostCount < 200) {
      return { conversionProbability: null, status: "COLLECTING_DATA" };
    }

    // Passed threshold, return mock probability based on phase 6 ML logic
    // Normally this would query an external ML model or run heuristic logic
    const mockProbability = 0.85;

    return { conversionProbability: mockProbability, status: "READY" };
  },

  async triggerRetraining(organizationId: string) {
    logger.info({ organizationId }, "Triggering ML model retraining job...");
    // Mock retraining trigger
    return { success: true, message: "Model retraining triggered successfully." };
  },
};
