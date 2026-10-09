import { Parser } from "json2csv";

import { FailedImportRow } from "./types";

/**
 * CSV columns written to the error report.
 */
const CSV_FIELDS: string[] = [
  "row",
  "reason",
  "name",
  "email",
  "phone",
  "company",
  "industry",
  "companySize",
  "jobTitle",
  "city",
  "state",
  "country",
  "language",
  "pinCode",
  "territory",
  "product",
  "budget",
  "source",
  "status",
  "assignedToId",
  "externalId",
  "tags",
  "note",
];

/**
 * Converts failed import rows into CSV text.
 */
export function buildErrorCsv(
  failedRows: FailedImportRow[]
): string {
  const parser = new Parser({
    fields: CSV_FIELDS,
  });

  const records = failedRows.map((row) => ({
    row: row.row,
    reason: row.reason,
    name: row.data.name ?? "",
    email: row.data.email ?? "",
    phone: row.data.phone ?? "",
    company: row.data.company ?? "",
    industry: (row.data as any).industry ?? "",
    companySize: (row.data as any).companySize ?? "",
    jobTitle: (row.data as any).jobTitle ?? "",
    city: row.data.city ?? "",
    state: (row.data as any).state ?? "",
    country: (row.data as any).country ?? "",
    language: (row.data as any).language ?? "",
    pinCode: (row.data as any).pinCode ?? "",
    territory: (row.data as any).territory ?? "",
    product: (row.data as any).product ?? "",
    budget: (row.data as any).budget ?? "",
    source: row.data.source ?? "",
    status: row.data.status ?? "",
    assignedToId: row.data.assignedToId ?? "",
    externalId: (row.data as any).externalId ?? "",
    tags: row.data.tags ?? "",
    note: row.data.note ?? (row.data as any).notes ?? "",
  }));

  return parser.parse(records);
}

/**
 * Generates the Error CSV.
 *
 * Returns:
 * - CSV string when failed rows exist.
 * - null when every row imported successfully.
 */
export function generateErrorCsv(
  failedRows: FailedImportRow[]
): string | null {
  if (failedRows.length === 0) {
    return null;
  }

  return buildErrorCsv(failedRows);
}