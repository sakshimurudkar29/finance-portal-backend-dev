import Groq from "groq-sdk";

/**
 * Zyoris Central Intelligence Layer — Groq API Gateway
 */
export const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || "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",
});

export const GROQ_REASONING_MODEL = "llama-3.3-70b-versatile";
export const GROQ_FAST_MODEL = "llama-3.1-8b-instant";

export const GROQ_MODELS = {
  /**
   * Complex Reasoning & Role-Adaptive Synthesis (<800ms target)
   * Used for: Morning Executive Briefings, Strategic Recommendations
   */
  REASONING: GROQ_REASONING_MODEL,

  /**
   * Ultra-Fast Classification & Anomaly Scoring (<200ms target)
   * Used for: Proactive Anomaly Cards, Urgency Categorization
   */
  FAST: GROQ_FAST_MODEL,
} as const;

