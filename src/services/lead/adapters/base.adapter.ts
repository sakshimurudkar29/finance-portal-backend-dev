import { createHash, randomUUID } from "crypto";
import { LeadStatus } from "@prisma/client";
import {
  LeadIdentityKeys,
  LeadIngestionChannel,
  NormalizedLeadContract,
} from "../../../contracts/leadIngestion.contract";
import {
  normalizeEmail,
  normalizePhone,
  normalizeExternalIdentifier,
} from "../../../utils/identityNormalization";

export interface LeadIngestionContext {
  organizationId: string;
  source?: string;
  sourceId?: string;
  eventId?: string;
  assignedToId?: string;
  receivedAt?: Date;
}

export interface ChannelAdapter<TInput = unknown> {
  readonly channel: LeadIngestionChannel;
  supports(sourceOrChannel: string, payload?: unknown): boolean;
  validate(payload: unknown): TInput;
  normalize(
    input: TInput,
    context: LeadIngestionContext
  ): Promise<NormalizedLeadContract> | NormalizedLeadContract;
}

/**
 * Parses and cleans full name into first and last names without destructive casing transforms.
 */
export function splitName(fullName?: string | null, fallback = "Unknown Lead"): {
  name: string;
  firstName: string | null;
  lastName: string | null;
} {
  if (!fullName || typeof fullName !== "string") {
    return { name: fallback, firstName: null, lastName: null };
  }

  const cleaned = fullName.trim().replace(/\s+/g, " ");
  if (!cleaned) {
    return { name: fallback, firstName: null, lastName: null };
  }

  const parts = cleaned.split(" ");
  if (parts.length === 1) {
    return { name: cleaned, firstName: parts[0], lastName: null };
  }

  const firstName = parts[0];
  const lastName = parts.slice(1).join(" ");
  return { name: cleaned, firstName, lastName };
}

/**
 * Safely parses budget to nonnegative finite float.
 */
export function normalizeBudget(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = typeof val === "number" ? val : parseFloat(String(val).replace(/[^0-9.-]+/g, ""));
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Normalizes tags array from strings or comma-separated string.
 */
export function normalizeTags(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) {
    return Array.from(
      new Set(
        val
          .filter((t): t is string => typeof t === "string")
          .map((t) => t.trim())
          .filter((t) => t.length > 0)
      )
    );
  }
  if (typeof val === "string") {
    return Array.from(
      new Set(
        val
          .split(",")
          .map((t) => t.trim())
          .filter((t) => t.length > 0)
      )
    );
  }
  return [];
}

/**
 * Deterministic identity keys computation for traceability and deduplication.
 * When primary identity attributes (externalKey, emailKey, phoneKey) are missing,
 * uses eventId if present, or a unique generated identity token so that two legitimate
 * leads lacking direct contact identifiers never falsely collapse into each other.
 */
export function computeIdentityKeys(
  organizationId: string,
  channel: LeadIngestionChannel,
  sourceId: string | null | undefined,
  rawEmail: string | null | undefined,
  rawPhone: string | null | undefined,
  eventId?: string | null | undefined
): LeadIdentityKeys {
  const emailKey = normalizeEmail(rawEmail);
  const phoneKey = normalizePhone(rawPhone);
  const { system, id } = normalizeExternalIdentifier(channel, sourceId);
  const externalKey = system && id ? `${system}:${id}` : id || null;

  // Primary dedupe identity: prefer external sourceId if present; fallback to email, phone, or eventId.
  // When direct contact identifiers are absent, isolate by eventId or unique token to prevent
  // false cross-lead deduplication.
  const identityComponent =
    externalKey ??
    emailKey ??
    phoneKey ??
    (eventId ? `event:${eventId}` : `unidentified:${randomUUID()}`);

  const dedupeKey = createHash("sha256")
    .update([organizationId, channel.toLowerCase(), identityComponent].join(":"))
    .digest("hex");

  return {
    dedupeKey,
    emailKey,
    phoneKey,
    externalKey,
  };
}

export { normalizeEmail, normalizePhone, normalizeExternalIdentifier };
