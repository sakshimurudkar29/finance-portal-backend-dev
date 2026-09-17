import { prisma } from "../../lib/prisma";
import { CompetitorDetector } from "./detectors/competitorDetector";
import { InactivityDetector } from "./detectors/inactivityDetector";
import { LegalProcurementDetector } from "./detectors/legalProcurementDetector";
import { MissingDecisionMakerDetector } from "./detectors/missingDecisionMakerDetector";
import { PricingIssueDetector } from "./detectors/pricingIssueDetector";
import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./detectors/types";
import { WeakEngagementDetector } from "./detectors/weakEngagementDetector";

export interface RiskEngineEvaluation {
  detectedRisks: DetectorResult[];
  allResults: DetectorResult[];
  asOfDate: Date;
}

export class DealRiskEngineService {
  /**
   * Load organization-scoped detector configs
   */
  public static async loadDetectorConfigs(
    organizationId: string
  ): Promise<Map<string, DetectorConfig>> {
    const configs = await prisma.dealRiskDetectorConfig.findMany({
      where: { organizationId },
    });

    const map = new Map<string, DetectorConfig>();
    for (const c of configs) {
      map.set(c.detector.toUpperCase(), {
        isEnabled: c.isEnabled,
        severity: c.severity as any,
        parameters: (c.parameters as Record<string, any>) || {},
      });
    }
    return map;
  }

  /**
   * Run all 6 detectors in memory against deal data deterministically
   */
  public static evaluateDeal(
    deal: DealDataForAnalysis,
    configs: Map<string, DetectorConfig>,
    asOfDate: Date = new Date()
  ): RiskEngineEvaluation {
    const results: DetectorResult[] = [
      InactivityDetector.run(deal, configs.get("INACTIVITY"), asOfDate),
      MissingDecisionMakerDetector.run(deal, configs.get("MISSING_DECISION_MAKER"), asOfDate),
      WeakEngagementDetector.run(deal, configs.get("WEAK_ENGAGEMENT"), asOfDate),
      PricingIssueDetector.run(deal, configs.get("PRICING_ISSUE"), asOfDate),
      CompetitorDetector.run(deal, configs.get("COMPETITOR_INVOLVEMENT"), asOfDate),
      LegalProcurementDetector.run(deal, configs.get("LEGAL_PROCUREMENT_DELAY"), asOfDate),
    ];

    const detectedRisks = results.filter((r) => r.detected);

    return {
      detectedRisks,
      allResults: results,
      asOfDate,
    };
  }

  /**
   * Persist detected risks to DealRisk table for the deal
   */
  public static async syncDealRisks(
    organizationId: string,
    dealId: string,
    detectedRisks: DetectorResult[],
    asOfDate: Date = new Date()
  ): Promise<void> {
    const activeRiskTypes = new Set(detectedRisks.map((r) => r.riskType));

    // 1. Resolve previously active risks that are no longer detected
    await prisma.dealRisk.updateMany({
      where: {
        dealId,
        organizationId,
        isActive: true,
        riskType: { notIn: Array.from(activeRiskTypes) },
      },
      data: {
        isActive: false,
        resolvedAt: asOfDate,
        resolutionNotes: "Automatically resolved: condition no longer detected by risk engine",
      },
    });

    // 2. Create or update active risks
    for (const risk of detectedRisks) {
      const existing = await prisma.dealRisk.findFirst({
        where: {
          dealId,
          organizationId,
          riskType: risk.riskType,
          isActive: true,
        },
      });

      if (existing) {
        await prisma.dealRisk.update({
          where: { id: existing.id },
          data: {
            severity: risk.severity,
            reason: risk.reason,
            evidence: risk.evidence,
            evidenceTimestamp: risk.evidenceTimestamp,
            detector: risk.detector,
            detectorVersion: risk.detectorVersion,
            detectedAt: asOfDate,
          },
        });
      } else {
        await prisma.dealRisk.create({
          data: {
            dealId,
            organizationId,
            riskType: risk.riskType,
            severity: risk.severity,
            reason: risk.reason,
            evidence: risk.evidence,
            evidenceTimestamp: risk.evidenceTimestamp,
            detector: risk.detector,
            detectorVersion: risk.detectorVersion,
            detectedAt: asOfDate,
            isActive: true,
          },
        });
      }
    }
  }
}

