import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";
import { whatsappLeadExtractionService } from "./whatsappLeadExtraction.service";

export interface WhatsAppConversationSummary {
  discussionOverview: string;
  summary: string;
  currentConversationStage:
  | "NEW_ENQUIRY"
  | "QUALIFICATION"
  | "REQUIREMENT_DISCUSSION"
  | "NEGOTIATION"
  | "FOLLOW_UP"
  | "CLOSING"
  | "POST_SALES";
  keyDecisions: string[];
  customerRequirements: string[];
  pendingActions: string[];
  followUpItems: {
    item: string;
    priority: "HIGH" | "MEDIUM" | "LOW";
  }[];
}

export interface WhatsAppSentimentAnalysis {
  overallSentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE";
  confidence: number;
  riskLevel: "LOW" | "MEDIUM" | "HIGH";
  intentLevel: "HIGH" | "MEDIUM" | "LOW";
  urgency: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  keyReasons: string[];
  recommendedNextAction: string;
}

export interface WhatsAppReplySuggestion {
  tone: string;
  text: string;
  confidence: number;
}

export interface WhatsAppReplySuggestionsMetadata {
  conversationStage:
  | "NEW_ENQUIRY"
  | "QUALIFICATION"
  | "REQUIREMENT_DISCUSSION"
  | "NEGOTIATION"
  | "FOLLOW_UP"
  | "CLOSING"
  | "POST_SALES";

  customerIntent:
  | "INFORMATION_REQUEST"
  | "PRICE_ENQUIRY"
  | "DEMO_REQUEST"
  | "FOLLOW_UP"
  | "PURCHASE_READY"
  | "OBJECTION"
  | "SUPPORT"
  | "GENERAL";

  reasoning: string;
}

export interface WhatsAppReplySuggestionsResult {
  suggestions: WhatsAppReplySuggestion[];
  metadata?: WhatsAppReplySuggestionsMetadata;
}

export class WhatsAppAiService {
  private static instance: WhatsAppAiService;

  private constructor() { }

  public static getInstance(): WhatsAppAiService {
    if (!WhatsAppAiService.instance) {
      WhatsAppAiService.instance = new WhatsAppAiService();
    }
    return WhatsAppAiService.instance;
  }

  /**
   * Alias for the extraction service to provide a unified API interface
   */
  public async extractLeadEntities(messageText: string, senderPhone: string) {
    return whatsappLeadExtractionService.extractLeadFromMessage(messageText, senderPhone);
  }

  /**
   * Generates a concise executive summary of a WhatsApp conversation
   */
 public async generateConversationSummary(
  conversationHistory: string,
  clientName: string
): Promise<WhatsAppConversationSummary | null> {
  const promptText = interpolateTemplate(
    "WHATSAPP_CONVERSATION_SUMMARY_TEMPLATE",
    {
      conversationHistory,
      clientName,
    }
  );

  try {
    const aiResponse =
      await modelRouter.routeCompletion<WhatsAppConversationSummary>({
        tier: "FAST",
        userPrompt: promptText,
        jsonFormat: true,
      });

    if (!aiResponse.success || !aiResponse.data) {
      return null;
    }

    return aiResponse.data;
  } catch {
    return null;
  }
}

  /**
   * Analyzes the sentiment and urgency of a WhatsApp conversation
   */
 public async analyzeSentiment(
  conversationHistory: string
): Promise<WhatsAppSentimentAnalysis | null> {
  const promptText = interpolateTemplate(
    "WHATSAPP_SENTIMENT_TEMPLATE",
    {
      conversationHistory,
    }
  );

  try {
    const aiResponse =
      await modelRouter.routeCompletion<WhatsAppSentimentAnalysis>({
        tier: "FAST",
        userPrompt: promptText,
        jsonFormat: true,
      });

    if (!aiResponse.success || !aiResponse.data) {
      return null;
    }

    return aiResponse.data;
  } catch {
    return null;
  }
}

  /**
   * Generates context-aware reply suggestions for the sales rep
   */
  public async generateReplySuggestions(
  conversationHistory: string,
  lastMessage: string,
  leadContext: string
): Promise<WhatsAppReplySuggestionsResult | null> {
  const promptText = interpolateTemplate(
    "WHATSAPP_REPLY_SUGGESTION_TEMPLATE",
    {
      conversationHistory,
      lastMessage,
      leadContext,
    }
  );

  try {
    const aiResponse =
      await modelRouter.routeCompletion<WhatsAppReplySuggestionsResult>({
        tier: "FAST",
        userPrompt: promptText,
        jsonFormat: true,
      });

    if (!aiResponse.success || !aiResponse.data) {
      return null;
    }

    return aiResponse.data;
  } catch {
    return null;
  }
}
}

export const whatsAppAiService = WhatsAppAiService.getInstance();
