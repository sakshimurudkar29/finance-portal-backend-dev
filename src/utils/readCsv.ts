import csv from "csv-parser";
import { Readable } from "stream";
import * as XLSX from "xlsx";
import { resolveHeaderToField, HEADER_ALIASES } from "../config/leadImportSchema";

export interface LeadCSVRow {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  industry?: string;
  companySize?: string;
  jobTitle?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: string;
  pinCode?: string;
  territory?: string;
  product?: string;
  budget?: string | number;
  source?: string;
  status?: string;
  assignedToId?: string;
  externalId?: string;
  tags?: string;
  note?: string;
  notes?: string;
  website?: string;
  address?: string;
  customFields?: Record<string, string>;
  [key: string]: unknown;
}

export { HEADER_ALIASES };

export function normalizeHeader(header?: string): string {
  return resolveHeaderToField(header);
}

export function trimValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

/**
 * Parses a CSV buffer into normalized LeadCSVRow objects.
 */
export function parseCSV(buffer: Buffer): Promise<LeadCSVRow[]> {
  return new Promise((resolve, reject) => {
    const rows: LeadCSVRow[] = [];

    Readable.from([buffer])
      .pipe(
        csv({
          mapHeaders: ({ header }) => resolveHeaderToField(header),
          mapValues: ({ value }) => trimValue(value),
        })
      )
      .on("data", (row: Record<string, string>) => {
        // Skip completely empty rows
        const hasData = Object.values(row).some((value) => value !== "");
        if (!hasData) {
          return;
        }

        const csvRow: LeadCSVRow = {
          name: row.name,
          email: row.email,
          phone: row.phone,
          company: row.company,
          industry: row.industry,
          companySize: row.companySize,
          jobTitle: row.jobTitle,
          city: row.city,
          state: row.state,
          country: row.country,
          language: row.language,
          pinCode: row.pinCode,
          territory: row.territory,
          product: row.product,
          budget: row.budget,
          source: row.source,
          status: row.status,
          assignedToId: row.assignedToId,
          externalId: row.externalId,
          tags: row.tags,
          note: row.note ?? row.notes,
          notes: row.notes ?? row.note,
          website: row.website,
          address: row.address,
          customFields: {},
        };

        // Capture all other custom headers
        for (const [key, val] of Object.entries(row)) {
          if (!HEADER_ALIASES[key] && key !== "customFields" && val) {
            csvRow.customFields![key] = String(val);
          }
        }

        rows.push(csvRow);
      })
      .on("end", () => {
        resolve(rows);
      })
      .on("error", (error) => {
        reject(error);
      });
  });
}

/**
 * Parses an Excel (.xlsx or .xls) buffer into normalized LeadCSVRow objects.
 */
export function parseExcel(buffer: Buffer): Promise<LeadCSVRow[]> {
  return new Promise((resolve, reject) => {
    try {
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) {
        return resolve([]);
      }
      const sheet = workbook.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
      });

      const rows: LeadCSVRow[] = [];

      for (const rawRow of rawRows) {
        const rowData: Record<string, string> = {};
        const customFields: Record<string, string> = {};
        for (const [key, val] of Object.entries(rawRow)) {
          const canonical = resolveHeaderToField(key);
          rowData[canonical] = trimValue(val);
          const rawKeyNorm = key.trim().toLowerCase().replace(/[\s_-]+/g, "");
          if (!HEADER_ALIASES[rawKeyNorm] && !HEADER_ALIASES[key] && trimValue(val)) {
            customFields[key] = trimValue(val);
          }
        }

        const hasData = Object.values(rowData).some((value) => value !== "");
        if (!hasData) continue;

        const csvRow: LeadCSVRow = {
          name: rowData.name,
          email: rowData.email,
          phone: rowData.phone,
          company: rowData.company,
          industry: rowData.industry,
          companySize: rowData.companySize,
          jobTitle: rowData.jobTitle,
          city: rowData.city,
          state: rowData.state,
          country: rowData.country,
          language: rowData.language,
          pinCode: rowData.pinCode,
          territory: rowData.territory,
          product: rowData.product,
          budget: rowData.budget,
          source: rowData.source,
          status: rowData.status,
          assignedToId: rowData.assignedToId,
          externalId: rowData.externalId,
          tags: rowData.tags,
          note: rowData.note ?? rowData.notes,
          notes: rowData.notes ?? rowData.note,
          website: rowData.website,
          address: rowData.address,
          customFields: Object.keys(customFields).length > 0 ? customFields : {},
        };

        rows.push(csvRow);
      }

      resolve(rows);
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * Universal spreadsheet parser supporting CSV, XLSX, and XLS.
 */
export async function parseSpreadsheet(
  buffer: Buffer,
  fileName?: string,
  mimeType?: string
): Promise<LeadCSVRow[]> {
  const lowerName = (fileName ?? "").toLowerCase();
  const lowerMime = (mimeType ?? "").toLowerCase();

  const isExcel =
    lowerName.endsWith(".xlsx") ||
    lowerName.endsWith(".xls") ||
    lowerMime.includes("spreadsheetml") ||
    lowerMime.includes("ms-excel");

  if (isExcel) {
    return parseExcel(buffer);
  }

  return parseCSV(buffer);
}
