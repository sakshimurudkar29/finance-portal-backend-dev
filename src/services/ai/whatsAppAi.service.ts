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

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch {
      // Fall through to deterministic fallback
    }

    const lines = (conversationHistory || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const lastLine = lines[lines.length - 1] || "Initial WhatsApp outreach";
    const lowerHistory = (conversationHistory || "").toLowerCase();

    const stage: WhatsAppConversationSummary["currentConversationStage"] =
      lowerHistory.includes("price") ||
      lowerHistory.includes("quote") ||
      lowerHistory.includes("discount")
        ? "NEGOTIATION"
        : lowerHistory.includes("demo") ||
          lowerHistory.includes("requirement") ||
          lowerHistory.includes("feature")
        ? "REQUIREMENT_DISCUSSION"
        : lines.length > 2
        ? "FOLLOW_UP"
        : "QUALIFICATION";

    return {
      discussionOverview: `WhatsApp conversation with ${clientName || "Customer"} (${lines.length} message(s) analyzed).`,
      summary: `Conversation with ${clientName || "Customer"} covering ${lines.length} recent message(s). Latest update: ${lastLine.slice(0, 200)}`,
      currentConversationStage: stage,
      keyDecisions: [],
      customerRequirements: lines
        .filter((l) => l.includes("INBOUND") || l.includes("Customer:"))
        .slice(-2)
        .map((l) => l.slice(0, 140)),
      pendingActions: [
        `Follow up with ${clientName || "the customer"} regarding the latest WhatsApp message.`,
      ],
      followUpItems: [
        {
          item: `Respond to ${clientName || "customer"} and confirm next steps.`,
          priority: "MEDIUM",
        },
      ],
    };
  }

  /**
   * Analyzes the sentiment and urgency of a WhatsApp conversation
   */
  public async analyzeSentiment(
    conversationHistory: string
  ): Promise<WhatsAppSentimentAnalysis | null> {
    const promptText = interpolateTemplate("WHATSAPP_SENTIMENT_TEMPLATE", {
      conversationHistory,
    });

    try {
      const aiResponse =
        await modelRouter.routeCompletion<WhatsAppSentimentAnalysis>({
          tier: "FAST",
          userPrompt: promptText,
          jsonFormat: true,
        });

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch {
      // Fall through to deterministic fallback
    }

    const lower = (conversationHistory || "").toLowerCase();
    const isNegative =
      lower.includes("cancel") ||
      lower.includes("issue") ||
      lower.includes("problem") ||
      lower.includes("unhappy") ||
      lower.includes("delay");
    const isPositive =
      lower.includes("thanks") ||
      lower.includes("great") ||
      lower.includes("interested") ||
      lower.includes("proceed") ||
      lower.includes("approved");

    return {
      overallSentiment: isNegative
        ? "NEGATIVE"
        : isPositive
        ? "POSITIVE"
        : "NEUTRAL",
      confidence: 0.75,
      riskLevel: isNegative ? "HIGH" : "LOW",
      intentLevel: isPositive ? "HIGH" : "MEDIUM",
      urgency: isNegative ? "HIGH" : "MEDIUM",
      keyReasons: [
        "Derived from recent WhatsApp message activity and keywords.",
      ],
      recommendedNextAction:
        "Send a timely follow-up addressing the customer's latest message.",
    };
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

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch {
      // Fall through to deterministic fallback
    }

    const lowerLast = (lastMessage || conversationHistory || "").toLowerCase();
    const isPricing =
      lowerLast.includes("price") ||
      lowerLast.includes("quote") ||
      lowerLast.includes("cost") ||
      lowerLast.includes("budget");
    const isDemo =
      lowerLast.includes("demo") ||
      lowerLast.includes("meeting") ||
      lowerLast.includes("call");

    return {
      suggestions: [
        {
          tone: "Professional",
          text: isPricing
            ? "Thank you for reaching out. I would be happy to share the detailed pricing breakdown and walk you through the options on a quick call."
            : isDemo
            ? "Thank you for your interest. Let me share a few time slots so we can schedule a walkthrough at your convenience."
            : "Thank you for the update! Please let me know if you have any questions or if we can schedule a quick call to discuss next steps.",
          confidence: 0.85,
        },
        {
          tone: "Concise",
          text: "Received, thank you! I am reviewing this now and will follow up with the details shortly.",
          confidence: 0.8,
        },
        {
          tone: "Consultative",
          text: "Could you share any specific requirements or timelines you are targeting so I can tailor the best recommendation for you?",
          confidence: 0.78,
        },
      ],
      metadata: {
        conversationStage: isPricing
          ? "NEGOTIATION"
          : isDemo
          ? "REQUIREMENT_DISCUSSION"
          : "FOLLOW_UP",
        customerIntent: isPricing
          ? "PRICE_ENQUIRY"
          : isDemo
          ? "DEMO_REQUEST"
          : "FOLLOW_UP",
        reasoning:
          "Generated grounded reply options based on the latest WhatsApp conversation context.",
      },
    };
  }
}

export const whatsAppAiService = WhatsAppAiService.getInstance();
