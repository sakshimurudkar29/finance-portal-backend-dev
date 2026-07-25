import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";
import { prisma } from "../../lib/prisma";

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

  private stripHtml(html: string): string {
    return html.replace(/<[^>]*>?/gm, '').replace(/\s\s+/g, ' ').trim();
  }

  /**
   * Generates a summary of an email thread
   */
  public async generateSummary(
    emailId: string
  ): Promise<EmailSummaryResult | null> {
    const email = await prisma.email.findUnique({ where: { id: emailId } });
    if (!email || !email.body) return null;

    const emailContent = this.stripHtml(email.body);
    const contextPayload = `Subject: ${email.subject}\nTo: ${email.to}\nDate: ${email.createdAt.toISOString()}`;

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
  public async generateReplySuggestion(payload: {
    emailId?: string;
    draftContext?: string;
    tone?: string;
  }): Promise<EmailReplySuggestionResult | null> {
    let emailContent = "No previous email context.";
    let contextPayload = `Tone requested: ${payload.tone || "Any"}\nDraft context: ${payload.draftContext || "None"}`;

    if (payload.emailId) {
      const email = await prisma.email.findUnique({ where: { id: payload.emailId } });
      if (email && email.body) {
        emailContent = this.stripHtml(email.body);
        contextPayload += `\nOriginal Subject: ${email.subject}\nOriginal To: ${email.to}`;
      }
    }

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
  public async generateSubjectSuggestion(payload: {
    threadContext?: string;
    draftBody?: string;
    purpose?: string;
  }): Promise<EmailSubjectSuggestionResult | null> {
    const emailContent = payload.threadContext ? this.stripHtml(payload.threadContext) : "No thread context.";
    const contextPayload = `Draft body: ${payload.draftBody || "None"}\nPurpose: ${payload.purpose || "None"}`;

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
