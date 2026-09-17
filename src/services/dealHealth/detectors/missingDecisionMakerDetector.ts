import { DealDataForAnalysis, DetectorConfig, DetectorResult } from "./types";

export class MissingDecisionMakerDetector {
  public static readonly DETECTOR_NAME = "MissingDecisionMakerDetector";
  public static readonly VERSION = "1.0.0";
  public static readonly RISK_TYPE = "MISSING_DECISION_MAKER";

  private static readonly DEFAULT_DM_TITLES = [
    "ceo",
    "cto",
    "cfo",
    "cro",
    "cmo",
    "cio",
    "coo",
    "chief",
    "vp",
    "vice president",
    "director",
    "head",
    "partner",
    "owner",
    "founder",
    "president",
    "managing director",
    "decision maker",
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

    const dmTitles: string[] =
      config?.parameters?.decisionMakerTitles ?? this.DEFAULT_DM_TITLES;

    const contact = deal.contact;

    if (!contact) {
      return {
        detected: true,
        riskType: this.RISK_TYPE,
        severity: config?.severity ?? "HIGH",
        reason: "No primary stakeholder or contact is linked to this deal.",
        evidence: {
          hasContact: false,
          contactId: null,
          contactPosition: null,
          checkedTitles: dmTitles,
        },
        evidenceTimestamp: asOfDate,
        detector: this.DETECTOR_NAME,
        detectorVersion: this.VERSION,
      };
    }

    const position = (contact.position || "").toLowerCase();
    const notes = (contact.notes || "").toLowerCase();

    const isDecisionMaker = dmTitles.some(
      (title) => position.includes(title) || notes.includes(title)
    );

    if (!isDecisionMaker) {
      return {
        detected: true,
        riskType: this.RISK_TYPE,
        severity: config?.severity ?? "HIGH",
        reason: `Linked stakeholder '${contact.name}' (${contact.position || "No Title"}) is not recognized as a decision maker.`,
        evidence: {
          hasContact: true,
          contactId: contact.id,
          contactName: contact.name,
          contactPosition: contact.position || null,
          isExecutive: false,
          checkedTitles: dmTitles,
        },
        evidenceTimestamp: asOfDate,
        detector: this.DETECTOR_NAME,
        detectorVersion: this.VERSION,
      };
    }

    return {
      detected: false,
      riskType: this.RISK_TYPE,
      severity: "LOW",
      reason: `Identified decision maker: ${contact.name} (${contact.position}).`,
      evidence: {
        hasContact: true,
        contactId: contact.id,
        contactName: contact.name,
        contactPosition: contact.position,
        isExecutive: true,
      },
      evidenceTimestamp: asOfDate,
      detector: this.DETECTOR_NAME,
      detectorVersion: this.VERSION,
    };
  }
}

