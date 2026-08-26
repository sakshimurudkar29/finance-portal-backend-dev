import { Router } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { prisma } from "../lib/prisma";
import { normalizeDealStage } from "../lib/dealStage";
import { simulateIngestionRun } from "../services/ingestionService";
import { validateWebhookSignature } from "../security/webhook";
import { detectColumns, analyzeRows, type UploadAnalysis } from "../services/fileAnalysisService";
import { generateDataSenseReport, type DataSenseReport } from "../services/dataSenseAnalysisService";
import { AppError, ErrorCode } from "../shared/error";

export const ingestionRouter = Router();

const upload = multer({ storage: multer.memoryStorage() });

export type LastUploadResult = UploadAnalysis & { dataSenseReport?: DataSenseReport };
const lastUploadAnalysisByOrganization = new Map<string, LastUploadResult>();

/**
 * @openapi
 * /ingestion/run:
 *   post:
 *     tags: [Ingestion]
 *     summary: Trigger ingestion run for current organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Ingestion result
 */
ingestionRouter.post("/run", async (req, res, next) => {
  try {
    const result = await simulateIngestionRun(req.user!.organizationId!);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ingestion/webhook/crm:
 *   post:
 *     tags: [Ingestion]
 *     summary: Receive CRM webhook event
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: x-zyoris-signature
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [externalId, name, stage, amount, currency]
 *             properties:
 *               externalId:
 *                 type: string
 *               name:
 *                 type: string
 *               stage:
 *                 type: string
 *               amount:
 *                 type: number
 *               currency:
 *                 type: string
 *               closeDate:
 *                 type: string
 *                 format: date-time
 *               owner:
 *                 type: string
 *     responses:
 *       200:
 *         description: Webhook processed
 *       400:
 *         description: Missing signature
 *       401:
 *         description: Invalid signature
 */
ingestionRouter.post("/webhook/crm", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const signature = req.headers["x-zyoris-signature"];

    if (typeof signature !== "string") {
      return next(AppError.badRequest("Missing webhook signature header."));
    }

    const bodyString = JSON.stringify(req.body);
    if (!validateWebhookSignature(bodyString, signature)) {
      return next(new AppError(ErrorCode.UNAUTHORIZED, "Invalid webhook signature.", 401));
    }

    const event = req.body as {
      externalId: string;
      name: string;
      stage: string;
      amount: number;
      currency: string;
      closeDate?: string;
      owner?: string;
    };

        await prisma.deal.upsert({
      where: { externalId: event.externalId },
      create: {
        organizationId,
        externalId: event.externalId,
        sourceSystem: "CRM",
        name: event.name,
            stage: normalizeDealStage(event.stage),
        amount: event.amount,
        currency: event.currency,
        closeDate: event.closeDate ? new Date(event.closeDate) : null,
        assignedToId: event.owner,
      },
      update: {
        organizationId,
        name: event.name,
            stage: normalizeDealStage(event.stage),
        amount: event.amount,
        currency: event.currency,
        closeDate: event.closeDate ? new Date(event.closeDate) : null,
        assignedToId: event.owner,
      },
    });

    return res.json({ status: "ok" });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ingestion/upload:
 *   post:
 *     tags: [Ingestion]
 *     summary: Upload CSV/Excel file and ingest rows
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file]
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       200:
 *         description: File ingested successfully
 *       400:
 *         description: Missing file or invalid format
 */
ingestionRouter.post("/upload", upload.single("file"), async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const anyReq = req as any;

    if (!anyReq.file) {
      return next(AppError.badRequest("No file uploaded. Please attach a CSV or Excel file."));
    }

    try {
      const workbook = XLSX.read(anyReq.file.buffer, { type: "buffer" });
      const sheetName = workbook.SheetNames[0];
      const sheet = workbook.Sheets[sheetName];
      const rows: Record<string, any>[] = XLSX.utils.sheet_to_json(sheet, { defval: null });

      const detected = detectColumns(rows);
      const analysisResult = analyzeRows(rows, detected);
      const analysis: UploadAnalysis = { ...analysisResult, detectedColumns: detected };
      const dataSenseReport = generateDataSenseReport(rows, analysis);
      lastUploadAnalysisByOrganization.set(organizationId, { ...analysis, dataSenseReport });

      let revenueCount = 0;
      let dealCount = 0;
      let expenseCount = 0;
      let marketingCount = 0;

      for (const row of rows) {
        const lowerKeys = Object.fromEntries(
          Object.entries(row).map(([k, v]) => [k.toString().toLowerCase(), v])
        );

        const type = (lowerKeys["type"] as string | null)?.toLowerCase() ?? null;

        const dateValue = lowerKeys["date"] ?? lowerKeys["transaction_date"];
        const amountValue = Number(lowerKeys["amount"] ?? lowerKeys["value"] ?? 0);
        const currency = (lowerKeys["currency"] as string) ?? "USD";

        if (type === "revenue" || (!type && dateValue && amountValue > 0)) {
          await prisma.revenue.create({
            data: {
              organizationId,
              sourceSystem: (lowerKeys["source"] as string) ?? "UPLOAD",
              date: new Date(dateValue),
              amount: amountValue,
              currency,
              segment: (lowerKeys["segment"] as string) ?? null,
            },
          });
          revenueCount += 1;
          continue;
        }

        if (type === "expense") {
          await prisma.expense.create({
            data: {
              organizationId,
              sourceSystem: (lowerKeys["source"] as string) ?? "UPLOAD",
              date: dateValue ? new Date(dateValue) : new Date(),
              amount: amountValue,
              currency,
              category: (lowerKeys["category"] as string) ?? null,
            },
          });
          expenseCount += 1;
          continue;
        }

        if (type === "marketing") {
          await prisma.marketingSpend.create({
            data: {
              organizationId,
              sourceSystem: (lowerKeys["source"] as string) ?? "UPLOAD",
              date: dateValue ? new Date(dateValue) : new Date(),
              channel: (lowerKeys["channel"] as string) ?? "Unknown",
              campaign: (lowerKeys["campaign"] as string) ?? null,
              amount: amountValue,
              currency,
            },
          });
          marketingCount += 1;
          continue;
        }

        if (type === "deal" || lowerKeys["name"] || lowerKeys["stage"]) {
          await prisma.deal.create({
            data: {
              organizationId,
              externalId: (lowerKeys["externalid"] as string) ?? null,
              sourceSystem: (lowerKeys["source"] as string) ?? "UPLOAD",
              name: (lowerKeys["name"] as string) ?? "Uploaded deal",
              stage: normalizeDealStage((lowerKeys["stage"] as string) ?? null),
              amount: amountValue || 0,
              currency,
              closeDate: dateValue ? new Date(dateValue) : null,
              assignedToId: (lowerKeys["owner"] as string) ?? null,
            },
          });
          dealCount += 1;
        }
      }

      return res.json({
        status: "ok",
        rowsIngested: rows.length,
        revenueCount,
        expenseCount,
        marketingCount,
        dealCount,
        analysis: lastUploadAnalysisByOrganization.get(organizationId),
      });
    } catch {
      return next(AppError.badRequest("Unable to parse file. Please upload a valid CSV or Excel file."));
    }
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ingestion/last-analysis:
 *   get:
 *     tags: [Ingestion]
 *     summary: Get latest upload analysis for current organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Analysis payload
 *       404:
 *         description: No analysis found
 */
ingestionRouter.get("/last-analysis", (req, res, next) => {
  try {
    const analysis = lastUploadAnalysisByOrganization.get(req.user!.organizationId!);
    if (!analysis) {
      return next(AppError.notFound("No upload analysis found. Please upload a file first."));
    }
    return res.json(analysis);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ingestion/summary:
 *   get:
 *     tags: [Ingestion]
 *     summary: Get ingested entity counts for organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Summary counters
 */
ingestionRouter.get("/summary", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const [dealCount, revenueCount, expenseCount, marketingCount, inventoryCount] =
      await Promise.all([
        prisma.deal.count({ where: { organizationId } }),
        prisma.revenue.count({ where: { organizationId } }),
        prisma.expense.count({ where: { organizationId } }),
        prisma.marketingSpend.count({ where: { organizationId } }),
        prisma.inventory.count({ where: { organizationId } }),
      ]);

    return res.json({
      dealCount,
      revenueCount,
      expenseCount,
      marketingCount,
      inventoryCount,
    });
  } catch (err) {
    return next(err);
  }
});
