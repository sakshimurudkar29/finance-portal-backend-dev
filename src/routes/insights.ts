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

    const dataset = await prisma.uploadedDataset.create({
      data: {
        organizationId,
        userId: user.userId,
        filename: file.originalname,
        fileType: file.mimetype,
        fileSize: file.size,
        fileUrl: "memory", // Storing entirely in DB/Memory for demo
      }
    });

    let parsedRows: any[] = [];
    let schemaSummary: string[] = [];

    if (file.originalname.endsWith(".csv")) {
      const stream = Readable.from(file.buffer.toString('utf-8'));
      await new Promise<void>((resolve, reject) => {
        stream
          .pipe(csvParser())
          .on("data", (data) => parsedRows.push(data))
          .on("end", resolve)
          .on("error", reject);
      });
    } else if (file.originalname.endsWith(".xlsx") || file.originalname.endsWith(".xls")) {
      const workbook = xlsx.read(file.buffer, { type: "buffer" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      parsedRows = xlsx.utils.sheet_to_json(sheet);
    } else {
       return res.status(400).json({ error: "Unsupported file type" });
    }

    await prisma.uploadedDataset.update({
      where: { id: dataset.id },
      data: { rowCount: parsedRows.length }
    });

    if (parsedRows.length > 0) {
      const keys = Object.keys(parsedRows[0]);
      schemaSummary = keys.map(k => `${k} (string)`);
      for (const k of keys) {
        await prisma.datasetColumn.create({
          data: { datasetId: dataset.id, name: k, type: "string" }
        });
      }
    }

    // Call Groq AI processing asynchronously
    generateAnalyticsAndInsights(dataset.id, schemaSummary, parsedRows, { ...dataset, user }).then(async () => {
      await prisma.uploadedDataset.update({ where: { id: dataset.id }, data: { status: "COMPLETED" } });
    }).catch(async (e) => {
      console.error(e);
      await prisma.uploadedDataset.update({ where: { id: dataset.id }, data: { status: "FAILED" } });
    });

    return res.json({ datasetId: dataset.id, message: "Upload started processing" });
  } catch (err) {
    next(err);
  }
});

insightsRouter.get("/dashboard/dataset/:id", async (req, res, next) => {
  try {
    const dataset = await prisma.uploadedDataset.findUnique({
      where: { id: req.params.id },
      include: { columns: true }
    });
    
    if (!dataset || dataset.organizationId !== req.user!.organizationId) {
      return res.status(404).json({ error: "Dataset not found" });
    }
    return res.json(dataset);
  } catch (err) {
    next(err);
  }
});

insightsRouter.get("/dashboard/insights/:id", async (req, res, next) => {
  try {
    const analyses = await prisma.datasetAnalysis.findMany({
      where: { datasetId: req.params.id }
    });
    return res.json(analyses);
  } catch (err) {
    next(err);
  }
});

insightsRouter.get("/dashboard/charts/:id", async (req, res, next) => {
  try {
    const charts = await prisma.generatedChart.findMany({
      where: { datasetId: req.params.id }
    });
    return res.json(charts);
  } catch (err) {
    next(err);
  }
});

insightsRouter.post("/dashboard/chat", async (req, res, next) => {
  try {
    const { datasetId, message, conversationId } = req.body;
    if (!datasetId || !message) {
      return res.status(400).json({ error: "Missing datasetId or message" });
    }
    const response = await chatWithDataset(datasetId, req.user!.userId, message, conversationId);
    return res.json(response);
  } catch (err) {
    next(err);
  }
});