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

    Readable.from(buffer)
      .pipe(
        csv({
          mapHeaders: ({ header }) =>
            header?.trim() ?? "",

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
        };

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