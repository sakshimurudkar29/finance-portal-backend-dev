import { DetectorResult, DealDataForAnalysis } from "./detectors/types";

export interface FactorScores {
  engagement: number;         // Max 20
  inactivity: number;         // Max 20
  stakeholderCoverage: number;// Max 20
  risk: number;               // Max 20
  pricing: number;            // Max 10
  competition: number;        // Max 10
}

export interface CalculatedDealHealth {
  score: number;
  status: "HEALTHY" | "WARNING" | "CRITICAL";
  factorScores: FactorScores;
  factors: Record<string, any>;
  calculatedAt: Date;
  modelVersion: string;
}

export class DealHealthScoreEngineService {
  public static readonly MODEL_VERSION = "1.0.0";

  /**
   * Deterministically calculate deal health score from deal data and risk detection results
   */
  public static calculate(
    deal: DealDataForAnalysis,
    detectedRisks: DetectorResult[],
    asOfDate: Date = new Date()
  ): CalculatedDealHealth {
    // 1. Engagement Factor (0 - 20)
    const windowStart = asOfDate.getTime() - 30 * 24 * 60 * 60 * 1000;
    const recentActivities = (deal.activities || []).filter(
      (a) => new Date(a.createdAt).getTime() >= windowStart
    ).length;
    const recentNotes = (deal.dealNotes || []).filter(
      (n) => new Date(n.createdAt).getTime() >= windowStart
    ).length;
    const recentMeetings = (deal.meetings || []).filter((m) => {
      const d = m.startTime || (m as any).date;
      return d && new Date(d).getTime() >= windowStart;
    }).length;
    const recentEmails = (deal.emails || []).filter(
      (e) => new Date(e.createdAt).getTime() >= windowStart
    ).length;

    const totalEngagement = recentActivities + recentNotes + recentMeetings + recentEmails;

    let engagementScore = 0;
    // 
    if (totalEngagement >= 3) engagementScore = 20;
   else if (totalEngagement >= 2) engagementScore = 15;
    else if (totalEngagement >= 1) engagementScore = 8;
    else engagementScore = 0;

    // 2. Inactivity Factor (0 - 20)
    const timestamps: number[] = [
      deal.updatedAt ? new Date(deal.updatedAt).getTime() : 0,
      deal.createdAt ? new Date(deal.createdAt).getTime() : 0,
    ];
    deal.activities?.forEach((a) => timestamps.push(new Date(a.createdAt).getTime()));
    deal.dealNotes?.forEach((n) => timestamps.push(new Date(n.createdAt).getTime()));
    deal.meetings?.forEach((m) => {
      const d = m.startTime || (m as any).date;
      if (d) timestamps.push(new Date(d).getTime());
    });
    deal.emails?.forEach((e) => timestamps.push(new Date(e.createdAt).getTime()));

    const latestTimestamp = Math.max(...timestamps);
    const msInactive = asOfDate.getTime() - latestTimestamp;
    const daysInactive = Math.max(0, Math.floor(msInactive / (1000 * 60 * 60 * 24)));

    let inactivityScore = 0;
    if (daysInactive <= 3) inactivityScore = 20;
    else if (daysInactive <= 7) inactivityScore = 16;
    else if (daysInactive <= 14) inactivityScore = 10;
    else if (daysInactive <= 30) inactivityScore = 4;
    else inactivityScore = 0;

    // 3. Stakeholder Coverage Factor (0 - 20)
    let stakeholderScore = 0;
    const contact = deal.contact;
    if (contact) {
      const pos = (contact.position || "").toLowerCase();
      const isExec = [
        "ceo", "cto", "cfo", "cro", "cmo", "cio", "coo", "chief", "vp",
        "vice president", "director", "head", "partner", "owner", "founder", "president",
      ].some((t) => pos.includes(t));

      if (isExec) stakeholderScore = 20;
      else if (contact.position) stakeholderScore = 12;
      else stakeholderScore = 6;
    } else {
      stakeholderScore = 0;
    }

    // 4. Risk Deduction Factor (0 - 20)
    let riskScore = 20;
    for (const r of detectedRisks) {
      if (r.severity === "CRITICAL") riskScore -= 10;
      else if (r.severity === "HIGH") riskScore -= 6;
      else if (r.severity === "MEDIUM") riskScore -= 3;
      else if (r.severity === "LOW") riskScore -= 1;
    }
    riskScore = Math.max(0, riskScore);

    // 5. Pricing Factor (0 - 10)
    let pricingScore = 10;
    if (!deal.amount || deal.amount <= 0) {
      pricingScore = 0;
    } else {
      const overdueInvoices = (deal.invoices || []).filter(
        (inv) => inv.status !== "PAID" && inv.dueDate && new Date(inv.dueDate).getTime() < asOfDate.getTime()
      );
      if (overdueInvoices.length > 0) pricingScore -= 5;

      const hasPricingRisk = detectedRisks.some((r) => r.riskType === "PRICING_ISSUE");
      if (hasPricingRisk && pricingScore > 3) pricingScore -= 3;
    }
    pricingScore = Math.max(0, pricingScore);

    // 6. Competition Factor (0 - 10)
    let competitionScore = 10;
    const competitorRisk = detectedRisks.find((r) => r.riskType === "COMPETITOR_INVOLVEMENT");
    if (competitorRisk) {
      const competitorsCount = competitorRisk.evidence?.detectedCompetitors?.length || 1;
      if (competitorsCount > 1) competitionScore = 2;
      else competitionScore = 5;
    }

    // Aggregate Total
    const rawScore =
      engagementScore +
      inactivityScore +
      stakeholderScore +
      riskScore +
      pricingScore +
      competitionScore;

    const finalScore = Math.min(100, Math.max(0, rawScore));

    let status: "HEALTHY" | "WARNING" | "CRITICAL";
    if (finalScore >= 75) status = "HEALTHY";
    else if (finalScore >= 50) status = "WARNING";
    else status = "CRITICAL";

    const factorScores: FactorScores = {
      engagement: engagementScore,
      inactivity: inactivityScore,
      stakeholderCoverage: stakeholderScore,
      risk: riskScore,
      pricing: pricingScore,
      competition: competitionScore,
    };

    const factors = {
      totalEngagementTouches30d: totalEngagement,
      daysInactive,
      hasContact: Boolean(contact),
      contactPosition: contact?.position ?? null,
      activeRisksCount: detectedRisks.length,
      dealAmount: deal.amount,
      hasCompetitorInvolvement: Boolean(competitorRisk),
    };

    return {
      score: finalScore,
      status,
      factorScores,
      factors,
      calculatedAt: asOfDate,
      modelVersion: this.MODEL_VERSION,
    };
  }
}

