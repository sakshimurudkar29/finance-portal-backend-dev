import * as XLSX from "xlsx";
import mammoth from "mammoth";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { detectColumns, analyzeRows } from "./fileAnalysisService";
import { LeadStatus, LeadActivityType } from "@prisma/client";
import { logger } from "../shared/logger";
import { normalizeDealStage } from "../lib/dealStage";
import { publishActivitySignal } from "./leadSignalEvent.service";
import { LeadCSVRow } from "../utils/readCsv";
import { normalizeRow } from "../utils/leadImportHelper";
import { validateRows } from "./import/csvValidation.service";
import { persistLeadBatch } from "./import/leadPersistence.service";
import { logLeadImportBatch } from "./import/activity.service";
import { resolveHeaderToField } from "../config/leadImportSchema";
import { ingestExternalExpense } from "./finance/expenseCoordinator.service";


const LEAD_PATTERNS = /^(name|full.?name|first.?name|contact|phone|mobile|phone.?number|email|email.?address|company|company.?name|firm|city|location|source|lead.?source)$/i;

const ANALYTICS_PATTERNS = /^(revenue|gross.?margin|margin|profit|net.?profit|demand|forecast|sales|amount|expense|cost|marketing|spend|inventory|quantity|mrr|arr|churn|conversion)$/i;


type RawRow = Record<string, unknown>;


export type DetectedType = "leads" | "analytics" | "mixed" | "unknown";

export interface ProcessResult {
  detectedType: DetectedType;
  rowsTotal: number;
  leadsCreated: number;
  rowsIngested: number;
  skippedRows: number;
  conflictsSkipped?: number;
  summary: string;
}

function detectFileType(headers: string[]): DetectedType {
  const normalized = headers.map((h) => h.trim());
  const hasLeadCols     = normalized.some((h) => LEAD_PATTERNS.test(h));
  const hasAnalyticsCols = normalized.some((h) => ANALYTICS_PATTERNS.test(h));

  if (hasLeadCols && hasAnalyticsCols) return "mixed";
  if (hasLeadCols)                     return "leads";
  if (hasAnalyticsCols)                return "analytics";
  return "unknown";
}


import { extractLeadsFromUnstructuredFile } from "./import/aiExtraction.service";

export async function parseFileToRows(
  buffer: Buffer,
  mimeType: string,
  fileName: string,
): Promise<RawRow[]> {
  const lowerName = fileName.toLowerCase();
  const isPdf =
    mimeType === "application/pdf" || lowerName.endsWith(".pdf");

  if (isPdf) {
    const rows = await extractLeadsFromUnstructuredFile({
      buffer,
      originalname: fileName,
      mimetype: mimeType || "application/pdf",
    } as Express.Multer.File);
    return rows as unknown as RawRow[];
  }

  const isDocx =
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    lowerName.endsWith(".docx");

  if (isDocx) {
    return parseDocxToRows(buffer);
  }

  const workbook  = XLSX.read(buffer, { type: "buffer" });
  const sheetName = workbook.SheetNames[0];
  const sheet     = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_json<RawRow>(sheet, { defval: null });
}

async function parseDocxToRows(buffer: Buffer): Promise<RawRow[]> {
  // Extract raw text from Word doc and try table-like parsing first.
  const result = await mammoth.extractRawText({ buffer });
  const rawText = result.value;
  const lines   = rawText.split("\n").map((l) => l.trim()).filter(Boolean);

  if (lines.length === 0) return [];

  const separator = lines[0].includes("\t") ? "\t"
    : lines[0].includes("|")               ? "|"
    : lines[0].includes(",")               ? ","
    : null;

  if (separator) {
    const headers = lines[0].split(separator).map((h) => h.trim());
    const tableRows: RawRow[] = [];

    for (let i = 1; i < lines.length; i++) {
      const values = lines[i].split(separator).map((v) => v.trim());
      if (values.length !== headers.length) continue;
      const row: RawRow = {};
      headers.forEach((h, idx) => { row[h] = values[idx]; });
      tableRows.push(row);
    }

    if (headers.length > 1 && tableRows.length > 0) return tableRows;
  }

  // Fallback: parse key-value style text.
  // Handles both multi-line (one pair per line) and single-line formats:
  //   "Name = Biswarup\nPhone = 7980539464"
  //   "Name = Biswarup Phone = 7980539464"
  // Strategy: join each paragraph block into one line, then extract all pairs
  // with a regex that uses lookahead to stop the value before the next key.
  const kvRows: RawRow[] = [];
  const blocks = rawText
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  const pairRegex = /([a-zA-Z][a-zA-Z0-9_./-]{0,40})\s*[:=]\s*([^:=\n\r]+?)(?=\s+[a-zA-Z][a-zA-Z0-9_./ -]{0,40}\s*[:=]|$)/g;

  for (const block of blocks) {
    const compact = block.replace(/\r?\n/g, " ").replace(/\s{2,}/g, " ").trim();
    const row: RawRow = {};

    pairRegex.lastIndex = 0;
    let match: RegExpExecArray | null;

    while ((match = pairRegex.exec(compact)) !== null) {
      const key   = match[1].trim().replace(/\s+/g, " ").toLowerCase();
      const value = match[2].trim();
      if (value.length > 0) row[key] = value;
    }

    if (Object.keys(row).length > 0) {
      kvRows.push(row);
    }
  }

  return kvRows;
}


function normalizeStr(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s === "" || s.toLowerCase() === "null" ? null : s;
}

function findHeader(row: RawRow, patterns: RegExp): string | null {
  return Object.keys(row).find((k) => patterns.test(k.trim())) ?? null;
}

async function createLeadsFromRows(
  rows: RawRow[],
  organizationId: string,
  uploadedById: string,
  fileUploadId: string,
): Promise<number> {
  const leadRows: LeadCSVRow[] = rows.map((raw) => {
    const mapped: LeadCSVRow = {};
    for (const [k, v] of Object.entries(raw)) {
      const canonical = resolveHeaderToField(k);
      mapped[canonical] = v !== null && v !== undefined ? String(v).trim() : "";
    }
    if (!mapped.source) {
      mapped.source = `file-upload:${fileUploadId}`;
    }
    return mapped;
  });

  const normalizedRows = leadRows.map(normalizeRow);
  const { validRows, failedRows } = await validateRows(organizationId, leadRows, normalizedRows);

  if (failedRows.length > 0) {
    logger.warn(
      {
        fileUploadId,
        failedCount: failedRows.length,
        sampleReasons: failedRows.slice(0, 5).map((f) => f.reason),
      },
      "Generic file upload: lead rows failed validation or were duplicates"
    );
  }

  if (validRows.length === 0) {
    return 0;
  }

  const context = {
    jobId: fileUploadId,
    organizationId,
    createdById: uploadedById,
  };

  const createdLeads = await prisma.$transaction(
    async (tx) => {
      const leads = await persistLeadBatch(tx, context, validRows);
      await logLeadImportBatch(tx, context, leads);
      return leads;
    },
    { timeout: 30000 }
  );

  return createdLeads.length;
}

interface IngestAnalyticsResult {
  ingested: number;
  conflictsSkipped: number;
}

async function ingestAnalyticsRows(
  rows: RawRow[],
  organizationId: string,
  buffer?: Buffer,
): Promise<IngestAnalyticsResult> {
  let ingested = 0;
  let conflictsSkipped = 0;
  const batchHash = buffer ? crypto.createHash("sha256").update(buffer).digest("hex").slice(0, 16) : null;
  let rowIndex = 0;

  for (const row of rows) {
    const currentRowIndex = rowIndex++;
    const lk = Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k.toString().toLowerCase().trim(), v])
    );

    const type        = (lk["type"] as string | null)?.toLowerCase() ?? null;
    const dateValue   = lk["date"] ?? lk["transaction_date"] ?? lk["month"] ?? lk["period"];
    const amountValue = Number(lk["amount"] ?? lk["revenue"] ?? lk["value"] ?? lk["sales"] ?? 0);
    const currency    = (lk["currency"] as string) ?? "USD";

    try {
      if (
        type === "revenue" ||
        (!type &&
          dateValue &&
          amountValue > 0 &&
          ((lk["revenue"] !== null && lk["revenue"] !== undefined) ||
            (lk["amount"] !== null && lk["amount"] !== undefined)))
      ) {
        await prisma.revenue.create({
          data: {
            organizationId,
            sourceSystem: (lk["source"] as string) ?? "UPLOAD",
            date:         new Date(dateValue as string),
            amount:       amountValue,
            currency,
            segment:      (lk["segment"] as string) ?? null,
          },
        });
        ingested++;
        continue;
      }

      if (
        type === "expense" ||
        (lk["expense"] !== null && lk["expense"] !== undefined) ||
        (lk["cost"] !== null && lk["cost"] !== undefined)
      ) {
        const expenseAmount = amountValue || Number(lk["expense"] ?? lk["cost"] ?? 0);
        const expenseDate = dateValue ? new Date(dateValue as string) : new Date();
        const rawExternalId = (lk["external_id"] ?? lk["externalid"] ?? lk["tx_id"] ?? lk["transaction_id"] ?? lk["reference"] ?? lk["id"]) as string | undefined;

        const result = await ingestExternalExpense({
          organizationId,
          amount: expenseAmount,
          currency,
          date: expenseDate,
          category: (lk["category"] as string) ?? null,
          sourceSystem: (lk["source"] as string) ?? "UPLOAD",
          externalId: rawExternalId ? String(rawExternalId) : undefined,
          batchHash: batchHash ?? undefined,
          rowIndex: currentRowIndex,
        });

        if (!result.isDuplicate) {
          ingested++;
        }
        continue;
      }

      if (
        type === "marketing" ||
        (lk["channel"] !== null && lk["channel"] !== undefined) ||
        (lk["campaign"] !== null && lk["campaign"] !== undefined)
      ) {
        await prisma.marketingSpend.create({
          data: {
            organizationId,
            sourceSystem: (lk["source"] as string) ?? "UPLOAD",
            date:         dateValue ? new Date(dateValue as string) : new Date(),
            channel:      (lk["channel"] as string) ?? "Unknown",
            campaign:     (lk["campaign"] as string) ?? null,
            amount:       amountValue,
            currency,
          },
        });
        ingested++;
        continue;
      }

      if (type === "deal" || (lk["stage"] !== null && lk["stage"] !== undefined)) {
        await prisma.deal.create({
          data: {
            organizationId,
            externalId:   (lk["externalid"] as string) ?? null,
            sourceSystem: (lk["source"] as string) ?? "UPLOAD",
            name:         (lk["name"] as string) ?? "Uploaded deal",
            stage:        normalizeDealStage((lk["stage"] as string) ?? null),
            amount:       amountValue || 0,
            currency,
            closeDate:    dateValue ? new Date(dateValue as string) : null,
            assignedToId:        (lk["owner"] as string) ?? null,
          },
        });
        ingested++;
      }
    } catch (err: any) {
      if (
        err?.statusCode === 409 ||
        err?.status === 409 ||
        err?.name === "ConflictError" ||
        err?.message?.includes("Conflicting financial data")
      ) {
        conflictsSkipped++;
        logger.warn(
          { err, rowIndex: currentRowIndex, organizationId },
          "Conflict detected during analytics expense ingestion: duplicate external ID with mismatched payload"
        );
      } else {
        logger.warn({ err, rowIndex: currentRowIndex }, "Skipped analytics row during upload processing");
      }
    }
  }

  return { ingested, conflictsSkipped };
}


export async function processUploadedFile(opts: {
  buffer:         Buffer;
  mimeType:       string;
  fileName:       string;
  organizationId: string;
  uploadedById:   string;
  fileUploadId:   string;
}): Promise<ProcessResult> {
  const { buffer, mimeType, fileName, organizationId, uploadedById, fileUploadId } = opts;

  const rows = await parseFileToRows(buffer, mimeType, fileName);

  if (rows.length === 0) {
    return {
      detectedType: "unknown",
      rowsTotal:    0,
      leadsCreated: 0,
      rowsIngested: 0,
      skippedRows:  0,
      conflictsSkipped: 0,
      summary:      "File contained no processable rows.",
    };
  }

  const headers      = Object.keys(rows[0]);
  const detectedType = detectFileType(headers);

  let leadsCreated = 0;
  let rowsIngested = 0;
  let conflictsSkipped = 0;

  if (detectedType === "leads" || detectedType === "mixed") {
    leadsCreated = await createLeadsFromRows(rows, organizationId, uploadedById, fileUploadId);
  }

  if (detectedType === "analytics" || detectedType === "mixed") {
    const analyticsResult = await ingestAnalyticsRows(rows, organizationId, buffer);
    rowsIngested = analyticsResult.ingested;
    conflictsSkipped = analyticsResult.conflictsSkipped;
  }
  const detected = detectColumns(rows);
  const analysis  = analyzeRows(rows, detected);

  const skippedRows = rows.length - leadsCreated - rowsIngested;

  const summaryParts: string[] = [];
  if (detectedType === "leads")     summaryParts.push(`Detected lead data. Created ${leadsCreated} leads from ${rows.length} rows.`);
  if (detectedType === "analytics") summaryParts.push(`Detected analytics data. Ingested ${rowsIngested} rows. ${analysis.summary}`);
  if (detectedType === "mixed")     summaryParts.push(`Detected mixed data. Created ${leadsCreated} leads and ingested ${rowsIngested} analytics rows.`);
  if (detectedType === "unknown")   summaryParts.push("File was saved but column types could not be determined. Please check the column headers.");
  if (conflictsSkipped > 0)         summaryParts.push(`Skipped ${conflictsSkipped} conflicting expense rows with mismatched financial payloads.`);

  return {
    detectedType,
    rowsTotal:    rows.length,
    leadsCreated,
    rowsIngested,
    skippedRows:  Math.max(0, skippedRows),
    conflictsSkipped,
    summary:      summaryParts.join(" "),
  };
}
