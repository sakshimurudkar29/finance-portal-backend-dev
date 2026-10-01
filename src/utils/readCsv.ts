import csv from "csv-parser";
import { Readable } from "stream";

export interface LeadCSVRow {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  source?: string;
  status?: string;
  assignedToId?: string;
  tags?: string;
  note?: string;
  customFields?: Record<string, string>;
}

/**
 * Spreadsheet programs commonly title-case headers (for example, "Full Name"
 * or "Email Address").  The import contract should not depend on the exact
 * casing or separator used in that header row.
 */
const HEADER_ALIASES: Record<string, keyof LeadCSVRow> = {
  name: "name",
  fullname: "name",
  leadname: "name",
  email: "email",
  emailaddress: "email",
  phone: "phone",
  phonenumber: "phone",
  mobilenumber: "phone",
  mobile: "phone",
  company: "company",
  companyname: "company",
  city: "city",
  source: "source",
  leadsource: "source",
  status: "status",
  leadstatus: "status",
  assignedtoid: "assignedToId",
  assigneeid: "assignedToId",
  tags: "tags",
  tag: "tags",
  note: "note",
  notes: "note",
};

function normalizeHeader(header?: string): string {
  const key = (header ?? "")
    .replace(/^\uFEFF/, "") // Excel UTF-8 BOM
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

  return HEADER_ALIASES[key] ?? key;
}

function trimValue(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value).trim();
}

export function parseCSV(
  buffer: Buffer
): Promise<LeadCSVRow[]> {
  return new Promise((resolve, reject) => {
    const rows: LeadCSVRow[] = [];

    // Pass the complete upload as one chunk. Passing a Buffer directly makes
    // stream implementations free to iterate its bytes instead of the CSV
    // content, which can result in headers not being recognized.
    Readable.from([buffer])
      .pipe(
        csv({
          mapHeaders: ({ header }) =>
            normalizeHeader(header),

          mapValues: ({ value }) =>
            trimValue(value),
        })
      )
      .on("data", (row: Record<string, string>) => {
        // Skip completely empty rows
        const hasData = Object.values(row).some(
          (value) => value !== ""
        );

        if (!hasData) {
          return;
        }

        const csvRow: LeadCSVRow = {
          name: row.name,
          email: row.email,
          phone: row.phone,
          company: row.company,
          city: row.city,
          source: row.source,
          status: row.status,
          assignedToId: row.assignedToId,
          tags: row.tags,
          note: row.note,
          customFields: {},
        };

        // Capture all other custom headers
        for (const [key, val] of Object.entries(row)) {
          if (!HEADER_ALIASES[key] && key !== "customFields" && val) {
            csvRow.customFields![key] = val;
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
