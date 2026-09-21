import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./types";

export class CompetitorDetector {
  public static readonly DETECTOR_NAME = "CompetitorDetector";
  public static readonly VERSION = "1.0.0";
  public static readonly RISK_TYPE = "COMPETITOR_INVOLVEMENT";

  private static readonly DEFAULT_COMPETITORS = [
    "salesforce",
    "hubspot",
    "pipedrive",
    "zoho",
    "microsoft dynamics",
    "dynamics 365",
    "oracle crm",
    "sap",
    "competitor",
    "competing vendor",
    "alternative vendor",
    "evaluating other",
    "evaluating another",
    "rfp with",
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

    const competitorsList: string[] =
      config?.parameters?.competitors ?? this.DEFAULT_COMPETITORS;

    const detectedMentions: Array<{ source: string; textSnippet: string; competitor: string }> = [];

    // Search in deal notes
    (deal.dealNotes || []).forEach((note) => {
      const text = (note.note || "").toLowerCase();
      competitorsList.forEach((comp) => {
        if (text.includes(comp.toLowerCase())) {
          detectedMentions.push({
            source: `DealNote (${note.id})`,
            competitor: comp,
            textSnippet: note.note.length > 80 ? note.note.substring(0, 80) + "..." : note.note,
          });
        }
      });
    });

    // Search in activities
    (deal.activities || []).forEach((act) => {
      const text = (act.message || "").toLowerCase();
      competitorsList.forEach((comp) => {
        if (text.includes(comp.toLowerCase())) {
          detectedMentions.push({
            source: `Activity (${act.type})`,
            competitor: comp,
            textSnippet: act.message.length > 80 ? act.message.substring(0, 80) + "..." : act.message,
          });
        }
      });
    });

    // Search in contact notes
    if (deal.contact?.notes) {
      const cNotes = deal.contact.notes.toLowerCase();
      competitorsList.forEach((comp) => {
        if (cNotes.includes(comp.toLowerCase())) {
          detectedMentions.push({
            source: `ContactNote (${deal.contact?.id})`,
            competitor: comp,
            textSnippet: deal.contact!.notes!.substring(0, 80),
          });
        }
      });
    }

    const isDetected = detectedMentions.length > 0;
    const uniqueCompetitors = Array.from(new Set(detectedMentions.map((d) => d.competitor)));

    return {
      detected: isDetected,
      riskType: this.RISK_TYPE,
      severity: isDetected ? config?.severity ?? "HIGH" : "LOW",
      reason: isDetected
        ? `Active competitor involvement identified (${uniqueCompetitors.join(", ")}).`
        : "No competitor activity or alternative vendors noted.",
      evidence: {
        detectedCompetitors: uniqueCompetitors,
        mentionsCount: detectedMentions.length,
        samples: detectedMentions.slice(0, 5),
      },
      evidenceTimestamp: asOfDate,
      detector: this.DETECTOR_NAME,
      detectorVersion: this.VERSION,
    };
  }
}

