/**
 * Normalizes an email address for consistent identity resolution and storage.
 * - Trims whitespace
 * - Converts to lower case
 * - Validates standard email structure
 * 
 * Returns normalized string or null if empty/invalid.
 */
export function normalizeEmail(email?: string | null): string | null {
  if (!email || typeof email !== "string") return null;
  const trimmed = email.trim().toLowerCase();
  if (!trimmed) return null;

  // Basic RFC 5322 compliant regex check
  const emailRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
  if (!emailRegex.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Normalizes a phone number for consistent identity resolution and storage.
 * - Removes non-digit characters except an optional leading '+'
 * - Converts international prefix '00' to '+'
 * - Standardizes formats (e.g., "+1 (555) 019-2834" -> "+15550192834")
 * 
 * Returns normalized string or null if empty/too short to be a valid phone number.
 */
export function normalizePhone(phone?: string | null): string | null {
  if (!phone || typeof phone !== "string") return null;
  let cleaned = phone.trim();
  if (!cleaned) return null;

  // Check if starts with 00 (international format in many countries)
  if (cleaned.startsWith("00")) {
    cleaned = "+" + cleaned.slice(2);
  }

  const hasLeadingPlus = cleaned.startsWith("+");
  // Keep only digits
  const digitsOnly = cleaned.replace(/\D/g, "");

  // Require minimum 7 digits and maximum 15 digits (ITU-T E.164 recommendation)
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return null;
  }

  return hasLeadingPlus ? `+${digitsOnly}` : digitsOnly;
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
