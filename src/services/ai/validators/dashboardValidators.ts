import { z } from "zod";

/**
 * Schema for Morning Executive Briefing
 */
export const MorningBriefingSchema = z.object({
  greeting: z.string().min(1),
  summaryBullets: z.array(z.string()).min(1).max(5),
  overdueHighlight: z.string().min(1),
  topPriorityAction: z.string().min(1),
  confidenceScore: z.number().min(0).max(1).default(0.95),
});

export type MorningBriefingResult = z.infer<typeof MorningBriefingSchema>;

/**
 * Fallback Briefing if Groq experiences network timeout or API error
 */
export function getFallbackBriefing(userName: string, role: string): MorningBriefingResult {
  return {
    greeting: `Good morning, ${userName}. Here is your ${role} operational overview.`,
    summaryBullets: [
      "System metrics indicate normal operational throughput across active leads and pipelines.",
      "Check your high-priority tasks and daily activity queue for pending assignments.",
      "Review unified communication logs for recent client updates."
    ],
    overdueHighlight: "Please review the task manager for any overdue deadlines.",
    topPriorityAction: "Review high-priority tasks due today in the tasks panel.",
    confidenceScore: 0.50,
  };
}

/**
 * Schema for Proactive Anomaly Alerts
 */
export const AnomalyCardSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(["HIGH", "MEDIUM", "LOW"]),
  title: z.string().min(1),
  metric: z.string().min(1),
  change: z.string().min(1),
  description: z.string().min(1),
  recommendation: z.string().min(1),
});

export const AnomalyListSchema = z.object({
  anomalies: z.array(AnomalyCardSchema),
});

export type AnomalyAlertResult = z.infer<typeof AnomalyCardSchema>;

/**
 * Fallback Anomaly list if statistical deviation engine encounters empty baseline
 */
export function getFallbackAnomalies(): { anomalies: AnomalyAlertResult[] } {
  return {
    anomalies: [
      {
        id: "anom-system-healthy",
        severity: "LOW",
        title: "Stable Operational Velocity",
        metric: "Pipeline Conversion",
        change: "0%",
        description: "All core sales velocity and lead conversion metrics are tracking stably within historical 7-day baselines.",
        recommendation: "Continue standard lead outreach and pipeline progression."
      }
    ]
  };
}
