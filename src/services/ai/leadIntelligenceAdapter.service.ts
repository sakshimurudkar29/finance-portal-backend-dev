import { modelRouter } from "./core/modelRouter";

export type AiLeadSuggestion = { action: string; rationale: string; priority: number; metadata?: Record<string, unknown> };

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`AI adapter timed out after ${timeoutMs}ms.`)), timeoutMs))]);
}

/** AI is deliberately isolated from persistence: callers only write a snapshot after this succeeds. */
export async function getAiLeadSuggestions(input: { leadName: string; fitScore: number; engagementScore: number }, timeoutMs = Number(process.env.LEAD_AI_TIMEOUT_MS ?? 8_000)): Promise<AiLeadSuggestion[]> {
  if (!process.env.GROQ_API_KEY) {
    return [{ action: "Review lead qualification", rationale: "AI is not configured; use the current fit and engagement scores for review.", priority: 50, metadata: { adapter: "deterministic-fallback" } }];
  }
  const result = await withTimeout(modelRouter.routeCompletion<{ suggestions?: AiLeadSuggestion[] }>({
    tier: "FAST", jsonFormat: true, maxTokens: 350, retries: 0,
    systemPrompt: "Return JSON only: { suggestions: [{ action, rationale, priority }] }. Suggestions must be concise CRM next steps.",
    userPrompt: `Lead ${input.leadName}: fit score ${input.fitScore}/100; engagement score ${input.engagementScore}. Provide at most three next actions.`,
  }), timeoutMs);
  if (!result.success) throw new Error(result.error ?? "AI adapter did not return a usable response.");
  return (result.data?.suggestions ?? []).slice(0, 3).filter((item) => item.action && item.rationale);
}
