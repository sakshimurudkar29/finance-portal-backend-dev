import { LeadCSVRow } from "./readCsv";
import {
  normalizeImportEmail,
  normalizeImportPhone,
  normalizeImportBudget,
  normalizeImportTags,
} from "../config/leadImportSchema";

import { CountryCode } from "libphonenumber-js";
import { normalizePhone } from "./identityNormalization";

export interface NormalizedLeadRow {
  name?: string;
  email: string | null;
  normalizedEmail?: string | null;
  phone: string | null;
  normalizedPhone?: string | null;
  company: string | null;
  industry: string | null;
  companySize: string | null;
  jobTitle: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  language: string | null;
  pinCode: string | null;
  territory: string | null;
  product: string | null;
  budget: number | null;
  source: string | null;
  status?: string;
  assignedToId: string | null;
  externalId: string | null;
  note: string | null;
  tags: string[];
  website?: string | null;
  address?: string | null;
  customFields?: Record<string, string>;
}

function normalizeString(value?: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeRow(row: LeadCSVRow, defaultCountry?: CountryCode | unknown): NormalizedLeadRow {
  const resolvedCountry: CountryCode =
    typeof defaultCountry === "string" && defaultCountry.length === 2
      ? (defaultCountry as CountryCode)
      : "IN";

  const statusStr = normalizeString(row.status);
  const noteStr = normalizeString(row.note ?? row.notes);
  const customFields: Record<string, string> = { ...(row.customFields || {}) };

  const websiteStr = normalizeString(row.website);
  if (websiteStr && !customFields.website) {
    customFields.website = websiteStr;
  }

  const addressStr = normalizeString(row.address);
  if (addressStr && !customFields.address) {
    customFields.address = addressStr;
  }

  const normEmail = normalizeImportEmail(row.email);
  const cleanPhone = normalizeImportPhone(row.phone);
  const normPhone = normalizePhone(row.phone, resolvedCountry);

  return {
    name: normalizeString(row.name) ?? undefined,
    email: normEmail,
    normalizedEmail: normEmail,
    phone: cleanPhone,
    normalizedPhone: normPhone,
    company: normalizeString(row.company),
    industry: normalizeString(row.industry),
    companySize: normalizeString(row.companySize),
    jobTitle: normalizeString(row.jobTitle),
    city: normalizeString(row.city),
    state: normalizeString(row.state),
    country: normalizeString(row.country),
    language: normalizeString(row.language),
    pinCode: normalizeString(row.pinCode),
    territory: normalizeString(row.territory),
    product: normalizeString(row.product),
    budget: normalizeImportBudget(row.budget),
    source: normalizeString(row.source),
    status: statusStr?.toUpperCase(),
    assignedToId: normalizeString(row.assignedToId),
    externalId: normalizeString(row.externalId),
    note: noteStr,
    tags: normalizeImportTags(row.tags),
    website: websiteStr,
    address: addressStr,
    customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
  };
}