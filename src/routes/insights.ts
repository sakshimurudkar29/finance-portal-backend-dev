import { Router } from "express";
import { prisma } from "../lib/prisma";
import { getActiveProvider } from "../services/aiProviderService";

export const insightsRouter = Router();

const INSIGHTS_SYSTEM_PROMPT = `You are an AI sales insights engine for a CRM platform.
You will be given JSON data about leads and deals.
Analyze it and return ONLY valid JSON (no markdown, no explanation) in this exact shape:
{
  "leadsNeedingFollowUp": [{ "id": "string", "name": "string", "reason": "string" }],
  "dealInsights": [{ "id": "string", "name": "string", "winProbability": number, "reason": "string" }]
}
winProbability must be a number between 0 and 1.`;

insightsRouter.get("/dashboard", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({ error: "Organization ID missing" });
    }

    const [leads, deals] = await Promise.all([
      prisma.lead.findMany({
        where: { organizationId, status: { notIn: ["WON", "LOST"] } },
        include: { activities: { orderBy: { createdAt: "desc" }, take: 1 } },
        take: 20,
      }),
      prisma.deal.findMany({
        where: { organizationId, stage: { notIn: ["WON", "LOST"] } },
        take: 20,
      }),
    ]);

    const dataForAI = {
      leads: leads.map((l) => ({
        id: l.id,
        name: l.name,
        status: l.status,
        daysSinceLastActivity: Math.floor(
          (Date.now() - (l.activities[0]?.createdAt ?? l.createdAt).getTime()) /
            (1000 * 60 * 60 * 24)
        ),
      })),
      deals: deals.map((d) => ({
        id: d.id,
        name: d.name,
        stage: d.stage,
        amount: d.amount,
      })),
    };

    const provider = getActiveProvider();
    let aiText: string;

    try {
      aiText = await provider.chat(
        [{ role: "user", content: JSON.stringify(dataForAI) }],
        INSIGHTS_SYSTEM_PROMPT
      );
    } catch (aiError) {
      console.error("AI provider failed:", aiError);
      return res.status(200).json({
        leadsNeedingFollowUp: [],
        dealInsights: [],
        generatedAt: new Date().toISOString(),
        fallback: true,
        message: "AI provider unavailable, returning empty insights",
      });
    }

    let parsed;
    try {
      const cleaned = aiText.replace(/```json|```/g, "").trim();
      parsed = JSON.parse(cleaned);
    } catch (parseError) {
      console.error("Failed to parse AI response:", aiText);
      return res.status(502).json({ error: "AI returned an unparseable response" });
    }

    return res.json({
      leadsNeedingFollowUp: parsed.leadsNeedingFollowUp ?? [],
      dealInsights: parsed.dealInsights ?? [],
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});