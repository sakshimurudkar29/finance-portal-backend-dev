import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./types";

export class LegalProcurementDetector {
  public static readonly DETECTOR_NAME = "LegalProcurementDetector";
  public static readonly VERSION = "1.0.0";
  public static readonly RISK_TYPE = "LEGAL_PROCUREMENT_DELAY";

  private static readonly LEGAL_TASK_KEYWORDS = [
    "legal",
    "contract",
    "procurement",
    "msa",
    "nda",
    "compliance",
    "security review",
    "terms",
    "redline",
    "vendor agreement",
  ];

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

    const keywords: string[] =
      config?.parameters?.legalKeywords ?? this.LEGAL_TASK_KEYWORDS;

    const delayedLegalTasks: Array<{ id: string; title: string; dueDate?: string; status: string }> = [];

    (deal.Task || []).forEach((t) => {
      const combined = `${t.title} ${t.description || ""}`.toLowerCase();
      const isLegalOrProcurement = keywords.some((kw) => combined.includes(kw));

      if (isLegalOrProcurement) {
        const isDone = t.status === "DONE" || t.status === "COMPLETED";
        const isPastDue = t.dueDate && new Date(t.dueDate).getTime() < asOfDate.getTime();

        if (!isDone && isPastDue) {
          delayedLegalTasks.push({
            id: t.id,
            title: t.title,
            dueDate: t.dueDate ? new Date(t.dueDate).toISOString() : undefined,
            status: t.status,
          });
        }
      }
    });

    // Also check if deal closeDate has slipped in an open stage
    const isOpenStage = !["WON", "LOST", "DEAD"].includes(deal.stage?.toUpperCase());
    const isCloseDateOverdue =
      isOpenStage &&
      deal.closeDate &&
      new Date(deal.closeDate).getTime() < asOfDate.getTime();

    const isDetected = delayedLegalTasks.length > 0 || Boolean(isCloseDateOverdue);

    let reason = "No legal or procurement blockers detected.";
    if (delayedLegalTasks.length > 0 && isCloseDateOverdue) {
      reason = `Legal/Procurement delay: ${delayedLegalTasks.length} overdue legal task(s) and deal close date (${new Date(deal.closeDate!).toISOString().split("T")[0]}) has passed.`;
    } else if (delayedLegalTasks.length > 0) {
      reason = `Legal/Procurement delay: ${delayedLegalTasks.length} legal/contract task(s) are overdue.`;
    } else if (isCloseDateOverdue) {
      reason = `Target close date (${new Date(deal.closeDate!).toISOString().split("T")[0]}) has passed while deal is in '${deal.stage}' stage.`;
    }

    const severity =
      config?.severity ??
      (delayedLegalTasks.length > 0 && isCloseDateOverdue ? "CRITICAL" : "HIGH");

    return {
      detected: isDetected,
      riskType: this.RISK_TYPE,
      severity: isDetected ? severity : "LOW",
      reason,
      evidence: {
        delayedLegalTasksCount: delayedLegalTasks.length,
        delayedLegalTasks,
        isCloseDateOverdue: Boolean(isCloseDateOverdue),
        closeDate: deal.closeDate ? new Date(deal.closeDate).toISOString() : null,
        currentStage: deal.stage,
      },
      evidenceTimestamp: asOfDate,
      detector: this.DETECTOR_NAME,
      detectorVersion: this.VERSION,
    };
  }
}

