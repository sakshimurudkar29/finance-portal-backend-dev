import schemaJson from "./leadImportSchema.json";
import { normalizeEmail as idNormEmail, normalizePhone as idNormPhone } from "../utils/identityNormalization";
import { LeadStatus } from "@prisma/client";

export type ImportFieldType =
  | "string"
  | "email"
  | "phone"
  | "number"
  | "enum"
  | "array";

export interface ImportFieldValidation {
  minLength?: number;
  maxLength?: number;
  format?: string;
  normalize?: string;
  min?: number;
  max?: number;
  enumValues?: string[];
  default?: string;
}

export interface ImportFieldConfig {
  field: string;
  label: string;
  type: ImportFieldType;
  required: boolean;
  aliases: string[];
  description: string;
  validation?: ImportFieldValidation;
}

export interface LeadImportSchemaConfig {
  version: string;
  title: string;
  description: string;
  fields: ImportFieldConfig[];
}

export const leadImportConfig = schemaJson as unknown as LeadImportSchemaConfig;

/**
 * Normalizes any header key by stripping BOM, special chars, whitespace, hyphens, and lowercase.
 */
export function cleanHeaderString(header?: string): string {
  if (!header) return "";
  return String(header)
    .replace(/^\uFEFF/, "") // Excel UTF-8 BOM
    .trim()
    .toLowerCase()
    .replace(/[\s_\-./\\]+/g, "");
}

/**
 * Pre-compiled dictionary mapping clean header variations to the canonical field name.
 * Built dynamically from `leadImportSchema.json`.
 */
export const HEADER_ALIASES: Record<string, string> = (() => {
  const map: Record<string, string> = {};

  for (const field of leadImportConfig.fields) {
    const canonical = field.field;
    // Map canonical clean name
    map[cleanHeaderString(canonical)] = canonical;

    // Map all declared aliases
    if (Array.isArray(field.aliases)) {
      for (const alias of field.aliases) {
        map[cleanHeaderString(alias)] = canonical;
      }
    }
  }

  // Common additional fallbacks
  map["notes"] = "notes";
  map["note"] = "notes";
  map["tags"] = "tags";
  map["tag"] = "tags";
  map["website"] = "website";
  map["web"] = "website";
  map["url"] = "website";
  map["site"] = "website";
  map["address"] = "address";
  map["street"] = "address";
  map["streetaddress"] = "address";
  map["fulladdress"] = "address";
  map["officeaddress"] = "address";
  map["location"] = "address";
  map["designation"] = "jobTitle";
  map["role"] = "jobTitle";
  map["position"] = "jobTitle";
  map["post"] = "jobTitle";
  map["ph"] = "phone";
  map["tel"] = "phone";
  map["mob"] = "phone";
  map["mobile"] = "phone";
  map["cell"] = "phone";
  map["mail"] = "email";
  map["mailid"] = "email";
  map["emailid"] = "email";

  return map;
})();

/**
 * Resolves any raw spreadsheet header string to its canonical Lead field name,
 * or returns the cleaned string if no alias matches.
 */
export function resolveHeaderToField(rawHeader?: string): string {
  const cleaned = cleanHeaderString(rawHeader);
  return HEADER_ALIASES[cleaned] ?? cleaned;
}

/**
 * Normalizes email using standard identity normalization and converts to lowercase.
 * Returns null for placeholders (e.g. "N/A", "none", "-") to avoid rejecting phone-only leads.
 */
export function normalizeImportEmail(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    [
      "n/a",
      "na",
      "none",
      "nil",
      "null",
      "undefined",
      "-",
      "--",
      "no",
      "no email",
      "not available",
      "unknown",
    ].includes(lower)
  ) {
    return null;
  }
  return idNormEmail(s) ?? s.toLowerCase();
}

/**
 * Normalizes phone number using standard E.164 normalization, preserving valid digits.
 * Returns null for empty or placeholder strings.
 */
export function normalizeImportPhone(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (
    [
      "n/a",
      "na",
      "none",
      "nil",
      "null",
      "undefined",
      "-",
      "--",
      "not available",
      "unknown",
    ].includes(lower)
  ) {
    return null;
  }
  const digitsOnly = s.replace(/\D/g, "");
  if (digitsOnly.length < 7) {
    return null;
  }
  return idNormPhone(s) ?? (s.startsWith("+") ? `+${digitsOnly}` : digitsOnly);
}

/**
 * Normalizes status to a valid LeadStatus enum, defaulting to NEW if empty or invalid.
 */
export function normalizeImportStatus(val: unknown): LeadStatus {
  if (!val) return LeadStatus.NEW;
  const upper = String(val).trim().toUpperCase();
  if (Object.values(LeadStatus).includes(upper as LeadStatus)) {
    return upper as LeadStatus;
  }
  return LeadStatus.NEW;
}

/**
 * Normalizes budget to a positive float or null.
 */
export function normalizeImportBudget(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const str = String(val).replace(/[$,€£\s]/g, "").trim();
  if (!str) return null;
  const num = Number(str);
  if (isNaN(num) || num < 0) return null;
  return num;
}

/**
 * Normalizes comma/semicolon separated tags into a clean deduplicated string array.
 */
export function normalizeImportTags(val: unknown): string[] {
  if (!val) return [];
  const raw = Array.isArray(val) ? val.join(",") : String(val);
  return raw
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .filter((tag, idx, arr) => arr.indexOf(tag) === idx);
}
