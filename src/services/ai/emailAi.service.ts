import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";

export interface EmailSummaryResult {
  summaryBullets: string[];
  sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE" | "URGENT";
  actionRequired: boolean;
  deadlineDetected: string | null;
}

export interface EmailReplySuggestionResult {
  suggestions: {
    tone: string;
    subject: string;
    body: string;
  }[];
}

export interface EmailSubjectSuggestionResult {
  subjectLines: {
    subject: string;
    rationale: string;
  }[];
}

export class EmailAiService {
  private static instance: EmailAiService;

  private constructor() {}

  public static getInstance(): EmailAiService {
    if (!EmailAiService.instance) {
      EmailAiService.instance = new EmailAiService();
    }
    return EmailAiService.instance;
  }

  /**
   * Generates a summary of an email thread
   */
  public async generateSummary(
    emailContent: string,
    contextPayload: string
  ): Promise<EmailSummaryResult | null> {
    const promptText = interpolateTemplate("EMAIL_AI_ASSISTANCE_TEMPLATE", {
      actionType: "SUMMARY",
      emailContent,
      contextPayload,
    });

    try {
      const aiResponse = await modelRouter.routeCompletion<EmailSummaryResult>({
        tier: "FAST",
        userPrompt: promptText,
        jsonFormat: true,
      });

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch (error: any) {
      console.warn("[EmailAiService] AI summary generation failed:", error.message);
    }
    return null;
  }

  /**
   * Generates context-aware reply suggestions for an email thread
   */
  public async generateReplySuggestion(
    emailContent: string,
    contextPayload: string
  ): Promise<EmailReplySuggestionResult | null> {
    const promptText = interpolateTemplate("EMAIL_AI_ASSISTANCE_TEMPLATE", {
      actionType: "REPLY_SUGGESTION",
      emailContent,
      contextPayload,
    });

    try {
      const aiResponse = await modelRouter.routeCompletion<EmailReplySuggestionResult>({
        tier: "REASONING",
        userPrompt: promptText,
        jsonFormat: true,
      });

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch (error: any) {
      console.warn("[EmailAiService] AI reply suggestion generation failed:", error.message);
    }
    return null;
  }

  /**
   * Generates subject line suggestions for a draft email
   */
  public async generateSubjectSuggestion(
    emailContent: string,
    contextPayload: string
  ): Promise<EmailSubjectSuggestionResult | null> {
    const promptText = interpolateTemplate("EMAIL_AI_ASSISTANCE_TEMPLATE", {
      actionType: "SUBJECT_SUGGESTION",
      emailContent,
      contextPayload,
    });

    try {
      const aiResponse = await modelRouter.routeCompletion<EmailSubjectSuggestionResult>({
        tier: "FAST",
        userPrompt: promptText,
        jsonFormat: true,
      });

      if (aiResponse.success && aiResponse.data) {
        return aiResponse.data;
      }
    } catch (error: any) {
      console.warn("[EmailAiService] AI subject suggestion generation failed:", error.message);
    }
    return null;
  }
}

export const emailAiService = EmailAiService.getInstance();
