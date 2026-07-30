import { prisma } from "../../lib/prisma";
import { modelRouter } from "./core/modelRouter";
import { interpolateTemplate } from "./templates/promptRegistry";

const MAX_THREAD_CHARACTERS = 24_000;
const AI_TIMEOUT_MS = 25_000;

export interface EmailThreadSummaryResult {
  mainDiscussionPoints: string[];
  decisionsMade: string[];
  outstandingQuestions: string[];
  actionItems: string[];
  nextRecommendedSteps: string[];
  sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE" | "URGENT";
}

export interface EmailReplySuggestionResult {
  suggestions: Array<{ tone: string; subject: string; body: string }>;
}

export interface EmailSubjectSuggestionResult {
  subjectLines: Array<{ subject: string; rationale: string; confidence?: number }>;
}

export class EmailAiService {
  private static instance: EmailAiService;

  public static getInstance(): EmailAiService {
    if (!EmailAiService.instance) EmailAiService.instance = new EmailAiService();
    return EmailAiService.instance;
  }

  private stripHtml(value: string): string {
    return value.replace(/<[^>]*>?/gm, " ").replace(/\s+/g, " ").trim();
  }

  /** Resolves an email or Gmail thread ID to its complete, organization-scoped thread. */
  public async getThread(emailId: string, organizationId: string) {
    const seed = await prisma.email.findFirst({
      where: { organizationId, OR: [{ id: emailId }, { gmailThreadId: emailId }] },
      select: { id: true, gmailThreadId: true },
    });
    if (!seed) return null;

    const emails = await prisma.email.findMany({
      where: {
        organizationId,
        ...(seed.gmailThreadId ? { gmailThreadId: seed.gmailThreadId } : { id: seed.id }),
      },
      select: {
        id: true, subject: true, body: true, to: true, direction: true,
        folder: true, createdAt: true, gmailThreadId: true,
      },
      orderBy: { createdAt: "asc" },
    });

    return { threadId: seed.gmailThreadId ?? seed.id, emails };
  }

  private formatThread(thread: NonNullable<Awaited<ReturnType<EmailAiService["getThread"]>>>): string {
    const messages = thread.emails.map((email) => {
      const sender = email.direction === "INBOUND" ? "Customer" : "Team";
      return `[${email.createdAt.toISOString()}] ${sender}\nSubject: ${email.subject}\n${this.stripHtml(email.body)}`;
    });
    const wholeThread = messages.join("\n\n---\n\n");
    if (wholeThread.length <= MAX_THREAD_CHARACTERS) return wholeThread;

    // Retain both the opening context and the most recent messages, which are most useful for replies.
    const half = Math.floor(MAX_THREAD_CHARACTERS / 2);
    return `${wholeThread.slice(0, half)}\n\n[Earlier thread content omitted for length]\n\n${wholeThread.slice(-half)}`;
  }

  private async complete<T>(actionType: "SUMMARY" | "REPLY_SUGGESTION" | "SUBJECT_SUGGESTION", emailContent: string, contextPayload: string, tier: "FAST" | "REASONING"): Promise<T> {
    const prompt = interpolateTemplate("EMAIL_AI_ASSISTANCE_TEMPLATE", { actionType, emailContent, contextPayload });
    const completion = modelRouter.routeCompletion<T>({ tier, userPrompt: prompt, jsonFormat: true });
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("AI request timed out")), AI_TIMEOUT_MS));
    const result = await Promise.race([completion, timeout]);
    if (!result.success || !result.data) throw new Error(result.error || "AI did not return a usable response");
    return result.data;
  }

  public async generateSummary(emailId: string, organizationId: string): Promise<{ threadId: string; messageCount: number; summary: EmailThreadSummaryResult }> {
    const thread = await this.getThread(emailId, organizationId);
    if (!thread) throw new EmailThreadNotFoundError();
    const summary = await this.complete<EmailThreadSummaryResult>(
      "SUMMARY", this.formatThread(thread),
      "Summarize the full thread. Do not invent decisions, commitments, deadlines, or action items.", "REASONING",
    );
    return { threadId: thread.threadId, messageCount: thread.emails.length, summary };
  }

  public async generateReplySuggestion(payload: { emailId: string; organizationId: string; draftContext?: string; tone?: string }) {
    const thread = await this.getThread(payload.emailId, payload.organizationId);
    if (!thread) throw new EmailThreadNotFoundError();
    const suggestions = await this.complete<EmailReplySuggestionResult>(
      "REPLY_SUGGESTION", this.formatThread(thread),
      `Requested tone: ${payload.tone || "Professional"}\nDraft context: ${payload.draftContext || "None"}\nProvide ready-to-send replies that answer the latest customer intent.`, "REASONING",
    );
    return { threadId: thread.threadId, messageCount: thread.emails.length, ...suggestions };
  }

  public async generateSubjectSuggestion(payload: { draftBody: string; threadContext?: string; purpose?: string }) {
    const emailContent = payload.threadContext ? this.stripHtml(payload.threadContext).slice(-MAX_THREAD_CHARACTERS) : "No conversation history supplied.";
    const subjectLines = await this.complete<EmailSubjectSuggestionResult>(
      "SUBJECT_SUGGESTION", emailContent,
      `Draft body: ${this.stripHtml(payload.draftBody)}\nPurpose: ${payload.purpose || "Not specified"}\nReturn concise, distinct professional subject options.`, "FAST",
    );
    return subjectLines;
  }
}

export class EmailThreadNotFoundError extends Error {
  constructor() {
    super("Email or email thread not found");
    this.name = "EmailThreadNotFoundError";
  }
}

export const emailAiService = EmailAiService.getInstance();
