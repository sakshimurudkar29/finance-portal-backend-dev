import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { HistoricalDatasetService } from "./historicalDataset.service";
import { WinProbabilityEngineService } from "./winProbabilityEngine.service";
import { WinProbabilitySnapshotService } from "./winProbabilitySnapshot.service";

export class DealWinProbabilityService {
  /**
   * Fetch target deal with its touchpoints, health, risks, and contact
   */
  public static async fetchDealForPrediction(organizationId: string, dealId: string) {
    const deal = await prisma.deal.findFirst({
      where: {
        id: dealId,
        organizationId,
      },
      include: {
        pipelineStage: {
          select: { order: true },
        },
        health: {
          select: { score: true, status: true },
        },
        risks: {
          where: { isActive: true },
          select: { id: true, severity: true, riskType: true },
        },
        contact: {
          select: { id: true, name: true, position: true },
        },
        _count: {
          select: {
            activities: true,
            emails: true,
            Task: true,
            meetings: true,
          },
        },
      },
    });

    if (!deal) {
      throw AppError.notFound(`Deal '${dealId}' not found or belongs to another organization`);
    }

    return deal;
  }

  /**
   * Calculate win probability for a deal, save an immutable snapshot, and return prediction details
   */
  public static async getDealWinProbability(
    organizationId: string,
    dealId: string,
    asOfDate: Date = new Date()
  ) {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    // 1. Fetch deal data verifying tenant ownership
    const deal = await this.fetchDealForPrediction(organizationId, dealId);

    // 2. Extract historical dataset from actual closed outcomes
    const historical = await HistoricalDatasetService.extractHistoricalDataset(organizationId);

    // 3. Extract deal feature vector
    const features = HistoricalDatasetService.extractDealFeatureVector(deal, asOfDate);

    // 4. Compute deterministic win probability prediction
    const prediction = WinProbabilityEngineService.calculate(features, historical, asOfDate);

    // 5. Store immutable prediction snapshot
    const snapshot = await WinProbabilitySnapshotService.createSnapshot(
      organizationId,
      dealId,
      prediction
    );

    return {
      dealId: deal.id,
      probability: prediction.probability,
      confidence: prediction.confidence,
      predictedOutcome: prediction.predictedOutcome,
      modelVersion: prediction.modelVersion,
      evidenceTimestamp: prediction.evidenceTimestamp,
      predictionTimestamp: prediction.predictionTimestamp,
      features: prediction.features,
      factorBreakdown: prediction.factorBreakdown,
      metadata: prediction.metadata,
      snapshotId: snapshot.id,
    };
  }

  /**
   * Sanitizes deal win probability response to remove internal model internals
   * (modelVersion, snapshotId, evidenceTimestamp, raw feature vectors) for customer views.
   */
  public static sanitizeWinProbabilityResponse(
    prediction: any,
    includeTechnical = false
  ) {
    if (includeTechnical) return prediction;

    const {
      modelVersion,
      snapshotId,
      evidenceTimestamp,
      features,
      metadata,
      ...customerFacing
    } = prediction;

    return customerFacing;
  }

  /**
   * Retrieve historical prediction snapshots for a deal
   */
  public static async getDealSnapshots(
    organizationId: string,
    dealId: string,
    limit = 50
  ) {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    // Verify deal exists and belongs to the organization
    await this.fetchDealForPrediction(organizationId, dealId);

    const snapshots = await WinProbabilitySnapshotService.getSnapshotsForDeal(
      organizationId,
      dealId,
      limit
    );

    return {
      dealId,
      count: snapshots.length,
      snapshots,
    };
  }
}
