import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./types";

export class InactivityDetector {
  public static readonly DETECTOR_NAME = "InactivityDetector";
  public static readonly VERSION = "1.0.0";
  public static readonly RISK_TYPE = "INACTIVITY";

  public static run(
    deal: DealDataForAnalysis,
    config?: DetectorConfig,
    asOfDate: Date = new Date()
  ): DetectorResult {
    const isEnabled = config?.isEnabled ?? true;
    if (!isEnabled) {
      return {
        detected: false,
        riskType: this.RISK_TYPE,
        severity: "LOW",
        reason: "Detector disabled",
        evidence: {},
        evidenceTimestamp: asOfDate,
        detector: this.DETECTOR_NAME,
        detectorVersion: this.VERSION,
      };
    }

    const thresholdDays = Number(config?.parameters?.inactivityDaysThreshold ?? 14);

    // Find the latest touchpoint across activities, notes, meetings, emails, and deal update
    const timestamps: number[] = [
      deal.updatedAt ? new Date(deal.updatedAt).getTime() : 0,
      deal.createdAt ? new Date(deal.createdAt).getTime() : 0,
    ];

    deal.activities?.forEach((a) => timestamps.push(new Date(a.createdAt).getTime()));
    deal.dealNotes?.forEach((n) => timestamps.push(new Date(n.createdAt).getTime()));
    deal.meetings?.forEach((m) => {
      const d = m.startTime || (m as any).date;
      if (d) timestamps.push(new Date(d).getTime());
    });
    deal.emails?.forEach((e) => timestamps.push(new Date(e.createdAt).getTime()));

    const latestActivityMillis = Math.max(...timestamps);
    const lastActivityDate = new Date(latestActivityMillis);
    const msDiff = asOfDate.getTime() - latestActivityMillis;
    const daysInactive = Math.max(0, Math.floor(msDiff / (1000 * 60 * 60 * 24)));

    const isDetected = daysInactive >= thresholdDays;

    const severity =
      config?.severity ?? (daysInactive >= thresholdDays * 2 ? "HIGH" : "MEDIUM");

    return {
      detected: isDetected,
      riskType: this.RISK_TYPE,
      severity: isDetected ? severity : "LOW",
      reason: isDetected
        ? `Deal has had no activity for ${daysInactive} days, exceeding the threshold of ${thresholdDays} days.`
        : `Deal activity is within the acceptable threshold (${daysInactive}/${thresholdDays} days).`,
      evidence: {
        lastActivityAt: lastActivityDate.toISOString(),
        daysInactive,
        thresholdDays,
        recentActivitiesCount: deal.activities?.length ?? 0,
        recentNotesCount: deal.dealNotes?.length ?? 0,
      },
      evidenceTimestamp: lastActivityDate,
      detector: this.DETECTOR_NAME,
      detectorVersion: this.VERSION,
    };
  }
}

