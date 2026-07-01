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
  "city",
  "source",
  "status",
  "assignedToId",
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

    city: row.data.city ?? "",

    source: row.data.source ?? "",

    status: row.data.status ?? "",

    assignedToId:
      row.data.assignedToId ?? "",

    tags: row.data.tags ?? "",

    note: row.data.note ?? "",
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