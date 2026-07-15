import Groq from "groq-sdk";

/**
 * Zyoris Central Intelligence Layer — Groq API Gateway
 */
export const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY || "",
});

export const GROQ_MODELS = {
  /**
   * Complex Reasoning & Role-Adaptive Synthesis (<800ms target)
   * Used for: Morning Executive Briefings, Strategic Recommendations
   */
  REASONING: "llama-3.3-70b-versatile",

  /**
   * Ultra-Fast Classification & Anomaly Scoring (<200ms target)
   * Used for: Proactive Anomaly Cards, Urgency Categorization
   */
  FAST: "llama-3.1-8b-instant",
} as const;
