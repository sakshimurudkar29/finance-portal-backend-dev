import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";

export interface WhatsAppLeadExtractionResult {
  isPotentialLead: boolean;
  confidence: number;
  extractedData: {
    name: string | null;
    phone: string;
    interest: string | null;
    budget: number | null;
    city: string | null;
    project: string | null;
    timeline: string | null;
  };
  aiTelemetry?: any;
}

export class WhatsAppLeadExtractionService {
  private static instance: WhatsAppLeadExtractionService;

  private constructor() {}

  public static getInstance(): WhatsAppLeadExtractionService {
    if (!WhatsAppLeadExtractionService.instance) {
      WhatsAppLeadExtractionService.instance = new WhatsAppLeadExtractionService();
    }
    return WhatsAppLeadExtractionService.instance;
  }

  /**
   * Analyzes an incoming WhatsApp message from an unknown sender to detect and extract lead entities.
   * Utilizes the EXTRACTION tier (e.g. llama-3.1-8b-instant) for low latency NLP extraction.
   */
  public async extractLeadFromMessage(
    messageText: string,
    senderPhone: string
  ): Promise<WhatsAppLeadExtractionResult | null> {
    if (!messageText || messageText.trim().length < 3) {
      // Too short to extract meaningful data
      return null;
    }

    const promptText = interpolateTemplate("WHATSAPP_LEAD_DETECTION_TEMPLATE", {
      messageText,
      senderPhone,
    });

    try {
      const aiResponse = await modelRouter.routeCompletion({
        tier: "FAST",
        userPrompt: promptText,
        jsonFormat: true,
      });

      if (aiResponse.success && aiResponse.data) {
        const data = aiResponse.data as WhatsAppLeadExtractionResult;
        
        // Validation check
        if (typeof data.isPotentialLead === "boolean" && data.extractedData) {
          // Normalize phone number to ensure it matches senderPhone if model hallucinated
          data.extractedData.phone = senderPhone;
          
          return {
            ...data,
            aiTelemetry: aiResponse.metrics,
          };
        }
      }
    } catch (error: any) {
      console.warn("[WhatsAppLeadExtractionService] AI extraction failed:", error.message);
    }

    // Default fallback if AI extraction fails or returns malformed response
    return null;
  }
}

export const whatsappLeadExtractionService = WhatsAppLeadExtractionService.getInstance();
