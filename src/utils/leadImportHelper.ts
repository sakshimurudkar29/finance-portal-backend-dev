import { LeadCSVRow } from "./readCsv";

export interface NormalizedLeadRow {
  name?: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  city: string | null;
  source: string | null;
  status?: string;
  assignedToId: string | null;
  note: string | null;
  tags: string[];
  customFields?: Record<string, string>;
}

function normalizeString(
  value?: string
): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0
    ? trimmed
    : null;
}

export function normalizeRow(
  row: LeadCSVRow
): NormalizedLeadRow {
  const status =
    normalizeString(row.status);

  const tags =
    normalizeString(row.tags)
      ?.split(",")
      .map(tag => tag.trim())
      .filter(Boolean)
      .filter(
        (tag, index, array) =>
          array.indexOf(tag) === index
      ) ?? [];

  return {
    name:
      normalizeString(row.name) ??
      undefined,

    email:
      normalizeString(row.email),

    phone:
      normalizeString(row.phone),

    company:
      normalizeString(row.company),

    city:
      normalizeString(row.city),

    source:
      normalizeString(row.source),

    status:
      status?.toUpperCase(),

    assignedToId:
      normalizeString(
        row.assignedToId
      ),

    note:
      normalizeString(row.note),

    tags,

    customFields: row.customFields,
  };
}