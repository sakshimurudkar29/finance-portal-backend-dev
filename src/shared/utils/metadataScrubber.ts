/**
 * Centralized metadata scrubber utility for redacting credentials, tokens,
 * credit card numbers, and secrets from financial audit logs and operational events.
 */

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /token/i,
  /secret/i,
  /authorization/i,
  /signedurl/i,
  /credential/i,
  /apikey/i,
  /cookie/i,
  /privatekey/i,
  /bearer/i,
  /creditcard/i,
  /cardnumber/i,
  /cvv/i,
  /ssn/i,
  /pin/i,
];

const CREDIT_CARD_REGEX = /\b(?:4[0-9]{3}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{1,4}|5[1-5][0-9]{2}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}|3[47][0-9]{2}[ -]?[0-9]{6}[ -]?[0-9]{5}|6(?:011|5[0-9]{2})[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4})\b/g;
const JWT_REGEX = /\beyJ[a-zA-Z0-9_-]{10,}\.eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g;
const BEARER_REGEX = /\bBearer\s+[a-zA-Z0-9_\-\.]{10,}\b/gi;
const IDENTIFIER_KEY_REGEX = /^(id|[a-zA-Z0-9_]*id|reference|status|currency|action)$/i;

function scrubStringValue(val: string): string {
  let result = val;
  if (CREDIT_CARD_REGEX.test(result)) {
    result = result.replace(CREDIT_CARD_REGEX, "[REDACTED_CARD]");
  }
  if (JWT_REGEX.test(result)) {
    result = result.replace(JWT_REGEX, "[REDACTED_TOKEN]");
  }
  if (BEARER_REGEX.test(result)) {
    result = result.replace(BEARER_REGEX, "Bearer [REDACTED_TOKEN]");
  }
  return result;
}

/**
 * Recursively scrubs sensitive keys and values from audit and event metadata.
 */
export function scrubSensitiveMetadata(data: any): any {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data === "string") {
    return scrubStringValue(data);
  }

  if (typeof data !== "object") {
    return data;
  }

  if (data instanceof Date) {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => scrubSensitiveMetadata(item));
  }

  const scrubbed: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    const isSensitiveKey = SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
    if (isSensitiveKey) {
      scrubbed[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      scrubbed[key] = scrubSensitiveMetadata(value);
    } else if (typeof value === "string") {
      const isIdentifierKey = IDENTIFIER_KEY_REGEX.test(key);
      scrubbed[key] = isIdentifierKey ? value : scrubStringValue(value);
    } else {
      scrubbed[key] = value;
    }
  }

  return scrubbed;
}
