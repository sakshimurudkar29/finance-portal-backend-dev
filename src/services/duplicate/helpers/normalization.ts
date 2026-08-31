/**
 * -------------------------------------------------------
 * Duplicate Helper Utilities
 * Normalization
 * -------------------------------------------------------
 *
 * Shared across:
 *
 * • duplicateFinder.service.ts
 * • mergeLead.service.ts
 * • mergeRelations.service.ts
 *
 * Responsibilities:
 *
 * • Normalize strings
 * • Normalize emails
 * • Normalize phone numbers
 * • Handle blank values safely
 *
 * NOTE:
 * These helpers NEVER throw exceptions.
 * They always return normalized values or null.
 * -------------------------------------------------------
 */

/**
 * -------------------------------------------------------
 * Checks whether a value is blank.
 *
 * Returns true for:
 *
 * null
 * undefined
 * ""
 * "    "
 * -------------------------------------------------------
 */
export function isBlank(
  value: string | null | undefined
): boolean {
  return (
    value === null ||
    value === undefined ||
    value.trim().length === 0
  );
}

/**
 * -------------------------------------------------------
 * Normalize Generic String
 * -------------------------------------------------------
 *
 * Rules
 *
 * • Trim whitespace
 * • Collapse multiple spaces
 * • Empty => null
 *
 * Example
 *
 * "  John   Doe  "
 *
 * becomes
 *
 * "John Doe"
 * -------------------------------------------------------
 */
export function normalizeString(
  value: string | null | undefined
): string | null {
  if (isBlank(value)) {
    return null;
  }

  return value!
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * -------------------------------------------------------
 * Normalize Email
 * -------------------------------------------------------
 *
 * Rules
 *
 * • Trim whitespace
 * • Convert to lowercase
 * • Empty => null
 *
 * Example
 *
 * "  JOHN@GMAIL.COM "
 *
 * becomes
 *
 * "john@gmail.com"
 * -------------------------------------------------------
 */
export function normalizeEmail(
  email: string | null | undefined
): string | null {
  const normalized =
    normalizeString(email);

  if (!normalized) {
    return null;
  }

  return normalized.toLowerCase();
}

/**
 * -------------------------------------------------------
 * Normalize Phone Number
 * -------------------------------------------------------
 *
 * Rules
 *
 * • Remove whitespace
 * • Remove dashes
 * • Remove brackets
 * • Remove dots
 * • Remove leading "+"
 * • Remove all non-digit characters
 *
 * Examples
 *
 * +91 98765-43210
 * -> 919876543210
 *
 * (987) 654-3210
 * -> 9876543210
 *
 * 98765 43210
 * -> 9876543210
 *
 * Empty => null
 * -------------------------------------------------------
 */
export function normalizePhone(
  phone: string | null | undefined
): string | null {
  if (isBlank(phone)) {
    return null;
  }

  const normalized = phone!
    .trim()
    .replace(/[^\d]/g, "");

  return normalized.length > 0
    ? normalized
    : null;
}