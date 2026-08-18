export interface AiIntentEvidence { score: number; confidence: number; evidence?: string }
export interface IntentSignals { pageViews?: number; pricingChecks?: number; demoRequests?: number }
export interface IntentScore { score: number; deterministicScore: number; aiContribution: number; acceptedAiEvidence: AiIntentEvidence[]; reasons: string[] }

export function scoreIntent(signals: IntentSignals, aiEvidence: AiIntentEvidence[] = [], confidenceThreshold = 0.7): IntentScore {
  const pageViews = Math.max(0, signals.pageViews ?? 0);
  const pricingChecks = Math.max(0, signals.pricingChecks ?? 0);
  const demoRequests = Math.max(0, signals.demoRequests ?? 0);
  const deterministicScore = Math.min(100, pageViews * 4 + pricingChecks * 18 + demoRequests * 40);
  const acceptedAiEvidence = aiEvidence.filter((item) => item.confidence >= confidenceThreshold && item.score >= 0 && item.score <= 1);
  const aiScore = acceptedAiEvidence.length
    ? acceptedAiEvidence.reduce((sum, item) => sum + item.score * 100, 0) / acceptedAiEvidence.length
    : 0;
  const aiContribution = acceptedAiEvidence.length ? aiScore * 0.35 : 0;
  const score = Math.round(Math.min(100, deterministicScore * 0.65 + aiContribution) * 100) / 100;
  const reasons = [
    ...(pageViews ? [`${pageViews} page view${pageViews === 1 ? "" : "s"}`] : []),
    ...(pricingChecks ? [`${pricingChecks} pricing check${pricingChecks === 1 ? "" : "s"}`] : []),
    ...(demoRequests ? [`${demoRequests} demo request${demoRequests === 1 ? "" : "s"}`] : []),
    ...acceptedAiEvidence.map((item) => item.evidence ?? `AI intent evidence accepted at ${(item.confidence * 100).toFixed(0)}% confidence`),
  ];
  return { score, deterministicScore, aiContribution, acceptedAiEvidence, reasons };
}
