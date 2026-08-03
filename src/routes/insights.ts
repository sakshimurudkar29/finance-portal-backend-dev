import { Router } from "express";
import { prisma } from "../lib/prisma";
import { getActiveProvider } from "../services/aiProviderService";
import multer from "multer";
import csvParser from "csv-parser";
import * as xlsx from "xlsx";
import { Readable } from "stream";
import { generateAnalyticsAndInsights } from "../services/ai/AnalyticsGenerationService";
import { chatWithDataset } from "../services/ai/DatasetChatService";

const upload = multer({ storage: multer.memoryStorage() });

export const insightsRouter = Router();

function getRoleTailoredInsightsPrompt(role?: string): string {
  const upperRole = (role || "EXECUTIVE").toUpperCase();
  const readableRole = upperRole.replace(/_/g, " ");

  let roleSpecificInstructions = `Focus on general sales velocity, lead engagement gaps, and deal stage progression.`;

  if (["CEO", "SALES_HEAD", "ADMIN"].includes(upperRole)) {
    roleSpecificInstructions = `Focus on strategic high-value deals at risk, negotiation stall points, and top revenue conversion opportunities for executive intervention.`;
  } else if (["CFO", "FINANCE_MANAGER", "FINANCE_EXECUTIVE"].includes(upperRole)) {
    roleSpecificInstructions = `Focus on financial exposure, contract value size, payment risk, and cash flow implications of delayed deals and stalled leads.`;
  } else if (["HR", "HR_MANAGER", "RECRUITER"].includes(upperRole)) {
    roleSpecificInstructions = `Focus on how incoming pipeline size impacts upcoming staffing requirements and sales representative workload distribution.`;
  } else if (["OPERATIONS_HEAD", "PROJECT_MANAGER"].includes(upperRole)) {
    roleSpecificInstructions = `Focus on project fulfillment requirements, delivery readiness, and operational capacity implications of high-probability deals about to close.`;
  } else if (["MARKETING_MANAGER", "MARKETING_EXECUTIVE"].includes(upperRole)) {
    roleSpecificInstructions = `Focus on lead acquisition responsiveness, channel quality indicators, and MQL-to-SQL conversion bottlenecks.`;
  }

  return `You are an AI sales and pipeline insights engine inside Zyoris.
Your current user holds the role of: ${readableRole}.
${roleSpecificInstructions}

You will be given JSON data about leads and deals.
Analyze it from the specific perspective of a ${readableRole} and return ONLY valid JSON (no markdown, no explanation) in this exact shape:
{
  "leadsNeedingFollowUp": [{ "id": "string", "name": "string", "reason": "string" }],
  "dealInsights": [{ "id": "string", "name": "string", "winProbability": number, "reason": "string" }]
}
winProbability must be a number between 0 and 1.
Ensure all reasons in 'reason' directly reflect the analytical priority of a ${readableRole}.`;
}

/**
 * @openapi
 * /insights/dashboard:
 *   get:
 *     tags: [Insights]
 *     summary: Get AI-generated sales insights for the dashboard widget
 *     description: >
 *       Returns AI-generated insights about leads needing follow-up and
 *       deal win probabilities, generated using the active AI provider
 *       (Groq, OpenAI, Claude, or Gemini depending on AI_PROVIDER).
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Insights generated successfully (or fallback empty insights if the AI provider is unavailable)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 leadsNeedingFollowUp:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       reason:
 *                         type: string
 *                 dealInsights:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       name:
 *                         type: string
 *                       winProbability:
 *                         type: number
 *                         format: float
 *                         minimum: 0
 *                         maximum: 1
 *                       reason:
 *                         type: string
 *                 generatedAt:
 *                   type: string
 *                   format: date-time
 *                 fallback:
 *                   type: boolean
 *                   description: True if the AI provider failed and empty insights were returned instead
 *                 message:
 *                   type: string
 *                   description: Present only when fallback is true
 *       400:
 *         description: Organization ID missing from authenticated user
 *       502:
 *         description: AI provider returned an unparseable response
 * */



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
      const systemPrompt = getRoleTailoredInsightsPrompt(user.role);
      aiText = await provider.chat(
        [{ role: "user", content: JSON.stringify(dataForAI) }],
        systemPrompt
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

insightsRouter.post("/dashboard/upload", upload.single("file"), async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId;
    const file = req.file;

    if (!organizationId || !file) {
      return res.status(400).json({ error: "Missing organization or file" });
    }

    const { handleDatasetUpload } = await import("../services/ai/uploadSessionService");
    
    // Hand off to the upload session service
    const session = await handleDatasetUpload(file.buffer, file.originalname, organizationId, user.userId);

    return res.json({
      message: "File uploaded successfully. Analysis started in background.",
      sessionId: session.id,
      status: session.status
    });
  } catch (err) {
    next(err);
  }
});

insightsRouter.get("/dashboard/session/:id", async (req, res, next) => {
  try {
    const session = await prisma.analysisSession.findUnique({
      where: { id: req.params.id },
      include: {
        dataset: { include: { columns: true } },
        insights: true,
        charts: true,
        forecasts: true
      }
    });
    
    if (!session || session.organizationId !== req.user!.organizationId) {
      return res.status(404).json({ error: "Session not found" });
    }
    return res.json(session);
  } catch (err) {
    next(err);
  }
});

insightsRouter.get("/dashboard/sessions", async (req, res, next) => {
  try {
    const sessions = await prisma.analysisSession.findMany({
      where: { organizationId: req.user!.organizationId as string },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        filename: true,
        status: true,
        createdAt: true,
        dataset: { select: { rowCount: true, columnCount: true, qualityScore: true } }
      }
    });
    return res.json(sessions);
  } catch (err) {
    next(err);
  }
});

insightsRouter.post("/dashboard/session/:id/chat", async (req, res, next) => {
  try {
    const { message, chatSessionId } = req.body;
    const sessionId = req.params.id;

    if (!sessionId || !message) {
      return res.status(400).json({ error: "Missing sessionId or message" });
    }
    
    // Check access
    const session = await prisma.analysisSession.findUnique({ where: { id: sessionId } });
    if (!session || session.organizationId !== req.user!.organizationId) {
      return res.status(403).json({ error: "Access denied" });
    }

    const response = await chatWithDataset(sessionId, req.user!.userId, message, chatSessionId);
    return res.json(response);
  } catch (err) {
    next(err);
  }
});

insightsRouter.delete("/dashboard/session/:id", async (req, res, next) => {
  try {
    const session = await prisma.analysisSession.findUnique({ where: { id: req.params.id } });
    if (!session || session.organizationId !== req.user!.organizationId) {
      return res.status(403).json({ error: "Access denied" });
    }

    await prisma.analysisSession.delete({ where: { id: session.id } });
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
});