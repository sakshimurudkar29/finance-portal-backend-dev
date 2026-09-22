import { prisma } from "../../lib/prisma";
import { WinProbabilityPrediction } from "./types";

export class WinProbabilitySnapshotService {
  /**
   * Persist a new immutable prediction snapshot
   */
  public static async createSnapshot(
    organizationId: string,
    dealId: string,
    prediction: WinProbabilityPrediction
  ) {
    const snapshot = await prisma.dealWinProbabilitySnapshot.create({
      data: {
        dealId,
        organizationId,
        probability: prediction.probability,
        confidence: prediction.confidence,
        modelVersion: prediction.modelVersion,
        predictionTimestamp: prediction.predictionTimestamp,
        evidenceTimestamp: prediction.evidenceTimestamp,
        features: prediction.features as any,
        metadata: {
          predictedOutcome: prediction.predictedOutcome,
          factorBreakdown: prediction.factorBreakdown,
          ...prediction.metadata,
        } as any,
      },
    });

    return snapshot;
  }

  /**
   * Retrieve immutable snapshot history for a deal ordered chronologically descending
   */
  public static async getSnapshotsForDeal(
    organizationId: string,
    dealId: string,
    limit = 50
  ) {
    return prisma.dealWinProbabilitySnapshot.findMany({
      where: {
        dealId,
        organizationId,
      },
      orderBy: {
        predictionTimestamp: "desc",
      },
      take: Math.min(100, Math.max(1, limit)),
    });
  }

  /**
   * Retrieve the latest prediction snapshot for a deal
   */
  public static async getLatestSnapshot(organizationId: string, dealId: string) {
    return prisma.dealWinProbabilitySnapshot.findFirst({
      where: {
        dealId,
        organizationId,
      },
      orderBy: {
        predictionTimestamp: "desc",
      },
    });
  }
}

