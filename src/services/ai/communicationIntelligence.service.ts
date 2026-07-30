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
    return null;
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
