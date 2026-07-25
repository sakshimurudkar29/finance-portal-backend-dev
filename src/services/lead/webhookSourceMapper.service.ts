import { LeadStatus } from "@prisma/client";

export type WebhookLeadSource =
  | "CRM"
  | "FACEBOOK"
  | "GOOGLE"
  | "WEBSITE";

export interface NormalizedWebhookLeadPayload {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  language: string | null;
  pinCode: string | null;
  territory: string | null;
  product: string | null;
  budget: number | null;
  source: string;
  status: LeadStatus;
  tags: string[];
  note: string | null;
}

type FacebookLeadPayload = {
  full_name?: string;
  email?: string;
  phone_number?: string;
  company_name?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: string;
  postal_code?: string;
  territory?: string;
  product?: string;
  budget?: number | string;
  note?: string;
  tags?: string[];
};

type GoogleLeadPayload = {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: string;
  pinCode?: string;
  territory?: string;
  product?: string;
  budget?: number | string;
  note?: string;
  tags?: string[];
};

type WebsiteLeadPayload = {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: string;
  pinCode?: string;
  territory?: string;
  product?: string;
  budget?: number | string;
  note?: string;
  tags?: string[];
};

type CrmLeadPayload = {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: string;
  pinCode?: string;
  territory?: string;
  product?: string;
  budget?: number | string;
  note?: string;
  tags?: string[];
};

function normalizeString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const normalized = value.trim();

  return normalized.length ? normalized : null;
}

function normalizeBudget(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const budget = Number(value);

  return Number.isFinite(budget) ? budget : null;
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((tag): tag is string => typeof tag === "string")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function buildPayload(
  source: WebhookLeadSource,
  payload: {
    name?: unknown;
    email?: unknown;
    phone?: unknown;
    company?: unknown;
    city?: unknown;
    state?: unknown;
    country?: unknown;
    language?: unknown;
    pinCode?: unknown;
    territory?: unknown;
    product?: unknown;
    budget?: unknown;
    note?: unknown;
    tags?: unknown;
  }
): NormalizedWebhookLeadPayload {
  return {
    name: normalizeString(payload.name) ?? "Unknown Lead",
    email: normalizeString(payload.email),
    phone: normalizeString(payload.phone),
    company: normalizeString(payload.company),
    city: normalizeString(payload.city),
    state: normalizeString(payload.state),
    country: normalizeString(payload.country),
    language: normalizeString(payload.language),
    pinCode: normalizeString(payload.pinCode),
    territory: normalizeString(payload.territory),
    product: normalizeString(payload.product),
    budget: normalizeBudget(payload.budget),
    note: normalizeString(payload.note),
    tags: normalizeTags(payload.tags),
    source,
    status: LeadStatus.NEW,
  };
}

function mapFacebookLead(
  payload: FacebookLeadPayload
): NormalizedWebhookLeadPayload {
  return buildPayload("FACEBOOK", {
    name: payload.full_name,
    email: payload.email,
    phone: payload.phone_number,
    company: payload.company_name,
    city: payload.city,
    state: payload.state,
    country: payload.country,
    language: payload.language,
    pinCode: payload.postal_code,
    territory: payload.territory,
    product: payload.product,
    budget: payload.budget,
    note: payload.note,
    tags: payload.tags,
  });
}

function mapGoogleLead(
  payload: GoogleLeadPayload
): NormalizedWebhookLeadPayload {
  return buildPayload("GOOGLE", payload);
}

function mapWebsiteLead(
  payload: WebsiteLeadPayload
): NormalizedWebhookLeadPayload {
  return buildPayload("WEBSITE", payload);
}

function mapCrmLead(
  payload: CrmLeadPayload
): NormalizedWebhookLeadPayload {
  return buildPayload("CRM", payload);
}

export function normalizeWebhookLeadPayload(
  source: WebhookLeadSource,
  payload: unknown
): NormalizedWebhookLeadPayload {
  switch (source) {
    case "FACEBOOK":
      return mapFacebookLead(payload as FacebookLeadPayload);

    case "GOOGLE":
      return mapGoogleLead(payload as GoogleLeadPayload);

    case "WEBSITE":
      return mapWebsiteLead(payload as WebsiteLeadPayload);

    case "CRM":
    default:
      return mapCrmLead(payload as CrmLeadPayload);
  }
}