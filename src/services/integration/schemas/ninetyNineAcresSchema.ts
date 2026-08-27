import { z } from "zod";

// ────────────────────────────────────────────────────────────────────────────
// Sanitization helpers — applied via Zod .transform() to every string field
// before it reaches business logic. Strips XSS vectors and normalizes input.
// ────────────────────────────────────────────────────────────────────────────

/** Strip HTML/script tags and collapse whitespace. */
function sanitizeString(value: string): string {
  return value
    .replace(/<[^>]*>/g, "")        // Strip HTML tags
    .replace(/[<>"'`]/g, "")        // Remove residual dangerous chars
    .replace(/\s+/g, " ")           // Collapse whitespace
    .trim();
}

/** Normalize Indian phone numbers to E.164-like format. */
function normalizePhone(value: string): string {
  // Strip all non-digit characters except leading +
  const digits = value.replace(/[^\d+]/g, "");

  // If starts with 0, assume Indian local → prepend +91
  if (digits.startsWith("0") && digits.length === 11) {
    return `+91${digits.slice(1)}`;
  }

  // If 10 digits with no prefix, assume Indian
  if (/^\d{10}$/.test(digits)) {
    return `+91${digits}`;
  }

  // If already has +, keep as-is
  if (digits.startsWith("+")) {
    return digits;
  }

  return digits;
}

// ────────────────────────────────────────────────────────────────────────────
// 99acres Webhook Payload — Zod Schema
//
// This schema validates the industry-standard real estate lead payload that
// 99acres (or a middleware like Zapier/Pabbly) will POST to our webhook.
// Every field is sanitized BEFORE it touches business logic.
// ────────────────────────────────────────────────────────────────────────────

export const ninetyNineAcresLeadPayloadSchema = z.object({
  /** Unique lead identifier from 99acres */
  lead_id: z
    .string({ required_error: "lead_id is required" })
    .min(1, "lead_id cannot be empty")
    .transform(sanitizeString),

  /** Full name of the prospect */
  name: z
    .string({ required_error: "name is required" })
    .min(1, "name cannot be empty")
    .max(200, "name exceeds 200 characters")
    .transform(sanitizeString),

  /** Contact email (optional — many 99acres leads omit email) */
  email: z
    .string()
    .email("Invalid email format")
    .max(320, "email exceeds 320 characters")
    .transform((v) => sanitizeString(v).toLowerCase())
    .optional()
    .nullable()
    .default(null),

  /** Contact phone — validated as 10–15 digit intl format */
  phone: z
    .string()
    .min(10, "phone must have at least 10 digits")
    .max(20, "phone exceeds 20 characters")
    .regex(
      /^\+?[\d\s\-()]{10,20}$/,
      "phone must contain 10-20 digits with optional + prefix",
    )
    .transform(normalizePhone)
    .optional()
    .nullable()
    .default(null),

  /** City where the property is located */
  city: z
    .string()
    .max(100)
    .transform(sanitizeString)
    .optional()
    .nullable()
    .default(null),

  /** Project or society name */
  project_name: z
    .string()
    .max(300)
    .transform(sanitizeString)
    .optional()
    .nullable()
    .default(null),

  /** Property type: Apartment, Villa, Plot, etc. */
  property_type: z
    .string()
    .max(100)
    .transform(sanitizeString)
    .optional()
    .nullable()
    .default(null),

  /** Budget range — minimum amount in INR */
  budget_min: z
    .number()
    .nonnegative("budget_min cannot be negative")
    .optional()
    .nullable()
    .default(null),

  /** Budget range — maximum amount in INR */
  budget_max: z
    .number()
    .nonnegative("budget_max cannot be negative")
    .optional()
    .nullable()
    .default(null),

  /** Locality / micro-market within the city */
  locality: z
    .string()
    .max(200)
    .transform(sanitizeString)
    .optional()
    .nullable()
    .default(null),

  /** Free-text message or remarks from the prospect */
  message: z
    .string()
    .max(2000, "message exceeds 2000 characters")
    .transform(sanitizeString)
    .optional()
    .nullable()
    .default(null),

  /** ISO-8601 timestamp of when the lead was generated on 99acres */
  timestamp: z
    .string()
    .datetime({ message: "timestamp must be a valid ISO-8601 datetime" })
    .optional()
    .nullable()
    .default(null),
});

/** TypeScript type inferred from the validated + transformed schema */
export type NinetyNineAcresLeadPayload = z.infer<typeof ninetyNineAcresLeadPayloadSchema>;

// ────────────────────────────────────────────────────────────────────────────
// Batch schema — accepts an array of leads for bulk webhook pushes
// ────────────────────────────────────────────────────────────────────────────

export const ninetyNineAcresBatchPayloadSchema = z.object({
  leads: z
    .array(ninetyNineAcresLeadPayloadSchema)
    .min(1, "At least one lead is required")
    .max(100, "Maximum 100 leads per batch"),
});

export type NinetyNineAcresBatchPayload = z.infer<typeof ninetyNineAcresBatchPayloadSchema>;
