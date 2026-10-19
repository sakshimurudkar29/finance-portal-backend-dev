import { parsePhoneNumber, CountryCode } from "libphonenumber-js";

/**
 * Resolves an organization's country string into a standard ISO 3166-1 alpha-2 CountryCode.
 * Defaults to 'IN' (India) if unspecified or unrecognized.
 */
export function resolveOrganizationCountryCode(country?: string | null): CountryCode {
  if (!country || typeof country !== "string") {
    return "IN";
  }
  const clean = country.trim().toUpperCase();
  if (clean.length === 2) {
    try {
      parsePhoneNumber("1234567890", clean as CountryCode);
      return clean as CountryCode;
    } catch {
      // Fall through to lookup
    }
  }

  const lookup: Record<string, CountryCode> = {
    INDIA: "IN",
    BHARAT: "IN",
    IND: "IN",
    "UNITED STATES": "US",
    USA: "US",
    US: "US",
    "UNITED KINGDOM": "GB",
    UK: "GB",
    GB: "GB",
    GREATBRITAIN: "GB",
    "UNITED ARAB EMIRATES": "AE",
    UAE: "AE",
    DUBAI: "AE",
    SINGAPORE: "SG",
    CANADA: "CA",
    AUSTRALIA: "AU",
    GERMANY: "DE",
    FRANCE: "FR",
    JAPAN: "JP",
  };

  const normalizedName = clean.replace(/[^A-Z]/g, "");
  return lookup[normalizedName] || "IN";
}

const INVALID_PLACEHOLDERS = new Set([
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
  "no phone",
  "not available",
  "unknown",
  "0",
  "0000000000",
  "false",
]);

/**
 * Normalizes an email address for consistent identity resolution and storage.
 * - Trims whitespace
 * - Converts to lower case
 * - Filters out placeholders
 * - Validates standard email structure
 * 
 * Returns normalized string or null if empty/invalid.
 */
export function normalizeEmail(email?: string | null): string | null {
  if (!email || typeof email !== "string") return null;
  let trimmed = email.trim().toLowerCase();
  if (!trimmed || INVALID_PLACEHOLDERS.has(trimmed)) return null;

  trimmed = trimmed.replace(/[.,;:/\\]+$/, "");

  // Extract email pattern if surrounded by text or trailing punctuation
  const match = trimmed.match(/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/i);
  if (!match) {
    return null;
  }
  const extracted = match[0].replace(/[.,;:/\\]+$/, "");
  return extracted;
}

/**
 * Normalizes a phone number for consistent identity resolution and storage.
 * - Filters out placeholders and invalid values
 * - Normalizes international prefixes ('00' to '+')
 * - Parses and canonicalizes to E.164 using libphonenumber-js and organization country policy
 * 
 * Returns canonical E.164 string (e.g. "+919876543210") or null if empty/invalid.
 */
export function normalizePhone(
  phone?: string | null,
  defaultCountry: CountryCode = "IN"
): string | null {
  if (!phone || typeof phone !== "string") return null;
  let cleaned = phone.trim();
  if (!cleaned) return null;

  const lower = cleaned.toLowerCase();
  if (INVALID_PLACEHOLDERS.has(lower)) {
    return null;
  }

  // Convert international prefix 00 to +
  if (cleaned.startsWith("00")) {
    cleaned = "+" + cleaned.slice(2).trim();
  }
  if (cleaned.startsWith("+00")) {
    cleaned = "+" + cleaned.slice(3).trim();
  }

  try {
    const parsed = parsePhoneNumber(cleaned, defaultCountry);
    if (parsed && parsed.isValid()) {
      return parsed.format("E.164");
    }
  } catch {
    // If libphonenumber fails, fallback to digits check
  }

  const digitsOnly = cleaned.replace(/\D/g, "");
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return null;
  }

  if (cleaned.startsWith("+")) {
    return `+${digitsOnly}`;
  }

  if (digitsOnly.length === 10 && defaultCountry === "IN") {
    return `+91${digitsOnly}`;
  }

  return digitsOnly;
}

/**
 * Normalizes external system identifier context.
 * - Normalizes system name to lowercase/trimmed
 * - Preserves ID structure while trimming whitespace
 */
export function normalizeExternalIdentifier(
  externalSystem?: string | null,
  externalId?: string | null
): { system: string | null; id: string | null } {
  const normalizedSystem = externalSystem && typeof externalSystem === "string" 
    ? externalSystem.trim().toLowerCase() 
    : null;
  const normalizedId = externalId && typeof externalId === "string" 
    ? externalId.trim() 
    : null;

  return {
    system: normalizedSystem || null,
    id: normalizedId || null,
  };
}
