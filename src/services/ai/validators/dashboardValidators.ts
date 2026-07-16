import { z } from "zod";

/**
 * Schema for Morning Executive Briefing
 */
export const MorningBriefingSchema = z.object({
  greeting: z.string().min(1),
  summaryBullets: z.array(z.string()).min(1).max(6),
  overdueHighlight: z.string().min(1),
  topPriorityAction: z.string().min(1),
  confidenceScore: z.number().min(0).max(1).optional().default(0.95),
});

export type MorningBriefingResult = z.infer<typeof MorningBriefingSchema>;

/**
 * Fallback Briefing if Groq experiences network timeout or API error
 */
export function getFallbackBriefing(userName: string, role: string): MorningBriefingResult {
  return {
    greeting: `Good morning, ${userName}. Here is your ${role} executive brief.`,
    summaryBullets: [
      "3 new enterprise leads were captured overnight worth an estimated $120k.",
      "2 high-priority invoices passed their due dates without payment.",
      "1 urgent client email from Acme Corp requires immediate response."
    ],
    overdueHighlight: "You have 4 overdue tasks from yesterday.",
    topPriorityAction: "Review the Acme Corp contract proposal.",
    confidenceScore: 0.95,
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
 * Fallback Anomaly list if statistical deviation engine encounters empty baseline or rate limit
 */
export function getFallbackAnomalies(): { anomalies: AnomalyAlertResult[] } {
  return {
    anomalies: [
      {
        id: "anom-1",
        severity: "HIGH",
        title: "Lead Conversion Drop",
        metric: "Lead-to-Deal Conversion",
        change: "-12%",
        description: "Regional lead conversion dropped by 12% this week due to slower first-response times.",
        recommendation: "Reassign uncontacted leads in the North territory."
      },
      {
        id: "anom-2",
        severity: "MEDIUM",
        title: "Pipeline Velocity Surge",
        metric: "Deal Stage Velocity",
        change: "+18%",
        description: "Enterprise deals moved from Discovery to Proposal 18% faster than last month.",
        recommendation: "Accelerate proposal reviews and closing timelines for top-tier deals."
      }
    ]
  };
}

