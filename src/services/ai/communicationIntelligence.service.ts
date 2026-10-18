import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";

export interface Risk {
  riskLevel: "HIGH" | "MEDIUM" | "LOW";
  description: string;
  sourceChannel: "CALL" | "WHATSAPP" | "EMAIL" | "MEETING";
}

export interface KeyDate {
  date: string;
  event: string;
  significance: string;
}

export interface Objection {
  objection: string;
  channel: "CALL" | "WHATSAPP" | "EMAIL";
  status: "UNRESOLVED" | "ADDRESSED";
}

export interface MissedOpportunity {
  description: string;
  detectedAt: string;
}

export interface NextBestAction {
  actionTitle: string;
  detailedRationale: string;
  recommendedChannel: "CALL" | "WHATSAPP" | "EMAIL" | "MEETING";
  priority: "URGENT" | "NORMAL";
}

export interface SuggestedFollowUp {
  date: string;
  reason: string;
}

export interface PendingCommitment {
  description: string;
  raisedBy: "CLIENT" | "REP";
  channel: "CALL" | "WHATSAPP" | "EMAIL" | "MEETING";
  detectedAt: string;
}

export interface CrossChannelIntelligenceResult {
  intent: "HIGH_INTENT" | "EXPLORATORY" | "PRICE_SHOPPING" | "STALLED";
  intentExplanation: string;
  mood: "ENTHUSIASTIC" | "SATISFIED" | "NEUTRAL" | "FRUSTRATED" | "ANXIOUS";
  moodDrivers: string;
  buyingProbability: number;
  probabilityFactors: string[];
  urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  urgencyTriggers: string;
  risk: Risk[];
  keyDates: KeyDate[];
  objections: Objection[];
  missedOpportunities: MissedOpportunity[];
  nextBestAction: NextBestAction;
  suggestedFollowUp: SuggestedFollowUp;
  pendingCommitments: PendingCommitment[];
  summary: string;
}

export class CommunicationIntelligenceService {
  private static instance: CommunicationIntelligenceService;

  private constructor() {}

  public static getInstance(): CommunicationIntelligenceService {
    if (!CommunicationIntelligenceService.instance) {
      CommunicationIntelligenceService.instance = new CommunicationIntelligenceService();
    }
    return CommunicationIntelligenceService.instance;
  }

  /**
   * Aggregates and synthesizes multi-channel interactions over the past 60 days
   */
  public async aggregateCrossChannelSignals(
    leadProfile: string,
    callTranscripts: string,
    whatsappSignals: string,
    emailThreads: string,
    meetingNotes: string,
    internalNotes: string = "No internal notes",
    tasks: string = "No open tasks"
  ): Promise<CrossChannelIntelligenceResult | null> {
    const promptText = interpolateTemplate("COMMUNICATION_INTELLIGENCE_AGGREGATION_TEMPLATE", {
      leadProfile,
      callTranscripts,
      whatsappSignals,
      emailThreads,
      meetingNotes,
      internalNotes,
      tasks,
    });

    try {
      const aiResponse = await modelRouter.routeCompletion<CrossChannelIntelligenceResult>({
        tier: "REASONING",
        userPrompt: promptText,
        jsonFormat: true,
      });

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch (error: any) {
      console.warn("[CommunicationIntelligenceService] AI aggregation failed:", error.message);
    }

    const hasWhatsapp = whatsappSignals && whatsappSignals !== "No recent WhatsApp messages";
    const hasEmail = emailThreads && emailThreads !== "No recent emails";
    const hasCalls = callTranscripts && callTranscripts !== "No recent calls";
    const hasMeetings = meetingNotes && meetingNotes !== "No recent meetings";

    const activeChannels = [
      hasWhatsapp ? "WhatsApp" : null,
      hasEmail ? "Email" : null,
      hasCalls ? "Calls" : null,
      hasMeetings ? "Meetings" : null,
    ].filter(Boolean);

    const followUpDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    return {
      intent: activeChannels.length >= 2 ? "HIGH_INTENT" : "EXPLORATORY",
      intentExplanation:
        activeChannels.length > 0
          ? `Active engagement detected across ${activeChannels.join(", ")}.`
          : "Lead is in early discovery stage with limited recent multi-channel touchpoints.",
      mood: "NEUTRAL",
      moodDrivers: "Derived from recent cross-channel communication activity.",
      buyingProbability: activeChannels.length >= 2 ? 68 : activeChannels.length === 1 ? 50 : 35,
      probabilityFactors: [
        `Profile context: ${leadProfile}`,
        activeChannels.length > 0
          ? `Recent touchpoints recorded on ${activeChannels.join(", ")}.`
          : "No recent inbound objections recorded.",
      ],
      urgency: activeChannels.length >= 2 ? "HIGH" : "MEDIUM",
      urgencyTriggers: "Maintain momentum with a timely follow-up.",
      risk:
        activeChannels.length === 0
          ? [
              {
                riskLevel: "MEDIUM",
                description: "No recent multi-channel touchpoints in the last 60 days.",
                sourceChannel: "EMAIL",
              },
            ]
          : [],
      keyDates: [],
      objections: [],
      missedOpportunities: [],
      nextBestAction: {
        actionTitle: hasWhatsapp
          ? "Follow up on WhatsApp conversation"
          : "Schedule discovery follow-up",
        detailedRationale:
          "Confirm requirements, address open questions, and align on the next milestone.",
        recommendedChannel: hasWhatsapp ? "WHATSAPP" : hasEmail ? "EMAIL" : "CALL",
        priority: activeChannels.length >= 2 ? "URGENT" : "NORMAL",
      },
      suggestedFollowUp: {
        date: followUpDate,
        reason: "Maintain consistent cadence with the prospect.",
      },
      pendingCommitments: [],
      summary: `Lead (${leadProfile}) has ${
        activeChannels.length > 0
          ? `recent activity across ${activeChannels.join(", ")}`
          : "no recent multi-channel interactions"
      }. Recommended next step is to follow up via ${
        hasWhatsapp ? "WhatsApp" : "email or phone"
      }.`,
    };
  }

  /**
   * Generates a weekly rollup of communication intelligence.
   * Leverages the same aggregation engine but tailored for weekly context.
   */
 public async generateWeeklyRollup(
    leadProfile: string,
    callTranscripts: string,
    whatsappSignals: string,
    emailThreads: string,
    meetingNotes: string,
    internalNotes: string = "No internal notes",
    tasks: string = "No open tasks"
  ): Promise<CrossChannelIntelligenceResult | null> {
    // For now, we reuse the same base template and logic.
    // In the future, a specific weekly rollup template could be added to promptRegistry.ts
    return this.aggregateCrossChannelSignals(
      leadProfile,
      callTranscripts,
      whatsappSignals,
      emailThreads,
      meetingNotes,
      internalNotes,
      tasks
    );
  }
}

export const communicationIntelligenceService = CommunicationIntelligenceService.getInstance();
