import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./types";

export class PricingIssueDetector {
  public static readonly DETECTOR_NAME = "PricingIssueDetector";
  public static readonly VERSION = "1.0.0";
  public static readonly RISK_TYPE = "PRICING_ISSUE";

  private static readonly DEFAULT_PRICING_KEYWORDS = [
    "too expensive",
    "budget constraint",
    "budget issue",
    "pricing objection",
    "discount request",
    "price pushback",
    "cannot afford",
    "cost prohibitive",
    "unreasonable price",
    "high cost",
    "no budget",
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

    const issues: string[] = [];
    const evidenceData: Record<string, any> = {
      dealAmount: deal.amount,
      currency: deal.currency,
    };

    // 1. Check deal amount is non-positive
    if (!deal.amount || deal.amount <= 0) {
      issues.push("Deal amount is zero or unassigned.");
      evidenceData.zeroOrMissingAmount = true;
    }

    // 2. Check for overdue/unpaid invoices
    const overdueInvoices = (deal.invoices || []).filter((inv) => {
      const isUnpaid = inv.status !== "PAID" && inv.status !== "CANCELLED";
      const isPastDue = inv.dueDate && new Date(inv.dueDate).getTime() < asOfDate.getTime();
      return isUnpaid && isPastDue;
    });

    if (overdueInvoices.length > 0) {
      issues.push(`${overdueInvoices.length} overdue unpaid invoice(s) linked to this deal.`);
      evidenceData.overdueInvoicesCount = overdueInvoices.length;
      evidenceData.overdueInvoiceIds = overdueInvoices.map((i) => i.id);
    }

    // 3. Check for pricing objections in deal notes & activities
    const keywords: string[] =
      config?.parameters?.pricingKeywords ?? this.DEFAULT_PRICING_KEYWORDS;

    const detectedMentions: string[] = [];

    (deal.dealNotes || []).forEach((note) => {
      const text = (note.note || "").toLowerCase();
      keywords.forEach((kw) => {
        if (text.includes(kw.toLowerCase())) {
          detectedMentions.push(`Note: "${kw}"`);
        }
      });
    });

    (deal.activities || []).forEach((act) => {
      const text = (act.message || "").toLowerCase();
      keywords.forEach((kw) => {
        if (text.includes(kw.toLowerCase())) {
          detectedMentions.push(`Activity: "${kw}"`);
        }
      });
    });

    if (detectedMentions.length > 0) {
      issues.push(`Pricing objections or budget barriers detected in communications.`);
      evidenceData.pricingObjectionMentions = detectedMentions.slice(0, 5);
    }

    const isDetected = issues.length > 0;
    const severity =
      config?.severity ??
      (deal.amount <= 0 || overdueInvoices.length > 0 ? "HIGH" : "MEDIUM");

    return {
      detected: isDetected,
      riskType: this.RISK_TYPE,
      severity: isDetected ? severity : "LOW",
      reason: isDetected
        ? `Pricing issues identified: ${issues.join("; ")}`
        : "No pricing discrepancies or objections detected.",
      evidence: evidenceData,
      evidenceTimestamp: asOfDate,
      detector: this.DETECTOR_NAME,
      detectorVersion: this.VERSION,
    };
  }
}

