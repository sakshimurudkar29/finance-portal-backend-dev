import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./types";

export class WeakEngagementDetector {
  public static readonly DETECTOR_NAME = "WeakEngagementDetector";
  public static readonly VERSION = "1.0.0";
  public static readonly RISK_TYPE = "WEAK_ENGAGEMENT";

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

    const windowDays = Number(config?.parameters?.windowDays ?? 30);
    const minInteractions = Number(config?.parameters?.minInteractions ?? 3);

    const windowStartMillis = asOfDate.getTime() - windowDays * 24 * 60 * 60 * 1000;

    const inWindowActivities = (deal.activities || []).filter(
      (a) => new Date(a.createdAt).getTime() >= windowStartMillis
    ).length;

    const inWindowNotes = (deal.dealNotes || []).filter(
      (n) => new Date(n.createdAt).getTime() >= windowStartMillis
    ).length;

    const inWindowMeetings = (deal.meetings || []).filter((m) => {
      const d = m.startTime || (m as any).date;
      return d && new Date(d).getTime() >= windowStartMillis;
    }).length;

    const inWindowEmails = (deal.emails || []).filter(
      (e) => new Date(e.createdAt).getTime() >= windowStartMillis
    ).length;

    const totalTouchpoints =
      inWindowActivities + inWindowNotes + inWindowMeetings + inWindowEmails;

    const isDetected = totalTouchpoints < minInteractions;
    const severity =
      config?.severity ?? (totalTouchpoints === 0 ? "HIGH" : "MEDIUM");

    return {
      detected: isDetected,
      riskType: this.RISK_TYPE,
      severity: isDetected ? severity : "LOW",
      reason: isDetected
        ? `Weak engagement: only ${totalTouchpoints} interaction(s) recorded in the last ${windowDays} days (threshold: ${minInteractions}).`
        : `Sufficient engagement: ${totalTouchpoints} interactions recorded in the last ${windowDays} days.`,
      evidence: {
        windowDays,
        totalTouchpoints,
        minInteractionsThreshold: minInteractions,
        breakdown: {
          activities: inWindowActivities,
          notes: inWindowNotes,
          meetings: inWindowMeetings,
          emails: inWindowEmails,
        },
      },
      evidenceTimestamp: asOfDate,
      detector: this.DETECTOR_NAME,
      detectorVersion: this.VERSION,
    };
  }
}

