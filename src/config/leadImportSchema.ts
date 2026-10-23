import schemaJson from "./leadImportSchema.json";
import { normalizeEmail as idNormEmail } from "../utils/identityNormalization";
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

export function cleanHeaderString(header?: string): string {
  if (!header) return "";
  return String(header)
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[\s_\-./\\]+/g, "");
}

export const HEADER_ALIASES: Record<string, string> = (() => {
  const map: Record<string, string> = {};

  for (const field of leadImportConfig.fields) {
    const canonical = field.field;
    map[cleanHeaderString(canonical)] = canonical;

    if (Array.isArray(field.aliases)) {
      for (const alias of field.aliases) {
        map[cleanHeaderString(alias)] = canonical;
      }
    }
  }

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

export function resolveHeaderToField(rawHeader?: string): string {
  const cleaned = cleanHeaderString(rawHeader);
  return HEADER_ALIASES[cleaned] ?? cleaned;
}

const EMAIL_PLACEHOLDERS = new Set([
  "n/a",
  "na",
  "none",
  "nil",
  "null",
  "undefined",
  "-",
  "--",
  "---",
  "no",
  "no email",
  "not available",
  "unknown",
]);

export function normalizeImportEmail(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (EMAIL_PLACEHOLDERS.has(lower)) {
    return null;
  }
  return idNormEmail(s) ?? lower;
}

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
      "---",
      "not available",
      "unknown",
    ].includes(lower)
  ) {
    return null;
  }
  const digitsOnly = s.replace(/\D/g, "");
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return null;
  }
  if (s.startsWith("+")) {
    return `+${digitsOnly}`;
  }
  if (s.startsWith("00")) {
    return `+${digitsOnly.slice(2)}`;
  }
  return digitsOnly;
}

export function normalizeImportStatus(val: unknown): LeadStatus {
  if (!val) return LeadStatus.NEW;
  const upper = String(val).trim().toUpperCase();
  if (Object.values(LeadStatus).includes(upper as LeadStatus)) {
    return upper as LeadStatus;
  }
  return LeadStatus.NEW;
}

export function normalizeImportBudget(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const str = String(val).replace(/[$,€£\s]/g, "").trim();
  if (!str) return null;
  const num = Number(str);
  if (isNaN(num) || num < 0) return null;
  return num;
}

export function normalizeImportTags(val: unknown): string[] {
  if (!val) return [];
  const raw = Array.isArray(val) ? val.join(",") : String(val);
  return raw
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter(Boolean)
    .filter((tag, idx, arr) => arr.indexOf(tag) === idx);
}
