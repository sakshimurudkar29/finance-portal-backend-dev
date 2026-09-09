import {
  FieldFreshnessStatus,
  OverallFreshnessStatus,
} from "../../types/customerEnrichment";

export const DEFAULT_FIELD_TTLS_DAYS: Record<string, number> = {
  // Contact & Communication (more volatile)
  phone: 30,
  email: 30,
  // Role & Sizing
  position: 60,
  companySize: 60,
  // Digital presence
  website: 90,
  description: 90,
  // Geographic / Address
  addressLine1: 180,
  addressLine2: 180,
  city: 180,
  state: 180,
  country: 365,
  pincode: 180,
  // Corporate identity
  industry: 180,
  companyName: 180,
  name: 90,
  legalName: 365,
  // Default fallback
  DEFAULT: 90,
};

/**
 * Calculates field expiration date given fieldName, fetch timestamp, and optional override TTL in days.
 */
export function calculateFieldExpiresAt(
  fieldName: string,
  fetchedAt: Date,
  customTtlDays?: number
): Date {
  const safeFetchedAt = fetchedAt instanceof Date && !isNaN(fetchedAt.getTime())
    ? fetchedAt
    : new Date();

  const ttlDays = customTtlDays !== undefined && customTtlDays > 0
    ? customTtlDays
    : (DEFAULT_FIELD_TTLS_DAYS[fieldName] ?? DEFAULT_FIELD_TTLS_DAYS.DEFAULT);

  return new Date(safeFetchedAt.getTime() + ttlDays * 86400000);
}

/**
 * Evaluates the freshness state of a single enriched field.
 */
export function computeFieldFreshness(
  field: {
    isUserOverride?: boolean;
    fetchedAt?: Date | string | null;
    expiresAt?: Date | string | null;
  },
  now = new Date()
): {
  status: FieldFreshnessStatus;
  isFresh: boolean;
  isStale: boolean;
  isExpired: boolean;
  explanation: string;
} {
  if (field.isUserOverride) {
    return {
      status: "USER_CORRECTED",
      isFresh: false,
      isStale: false,
      isExpired: false,
      explanation: "User manually edited this field; provider updates are locked.",
    };
  }

  if (!field.fetchedAt || !field.expiresAt) {
    return {
      status: "NOT_ENRICHED",
      isFresh: false,
      isStale: true,
      isExpired: true,
      explanation: "Field has not been enriched yet.",
    };
  }

  const fetchedDate = field.fetchedAt instanceof Date
    ? field.fetchedAt
    : new Date(field.fetchedAt);
  const expiresDate = field.expiresAt instanceof Date
    ? field.expiresAt
    : new Date(field.expiresAt);

  if (isNaN(fetchedDate.getTime()) || isNaN(expiresDate.getTime())) {
    return {
      status: "NOT_ENRICHED",
      isFresh: false,
      isStale: true,
      isExpired: true,
      explanation: "Invalid or missing enrichment timestamp.",
    };
  }

  // Guard against clock skew: clamp future fetchedDate to now
  const safeFetched = fetchedDate.getTime() > now.getTime() ? now : fetchedDate;

  if (now.getTime() >= expiresDate.getTime()) {
    const daysElapsed = Math.round((now.getTime() - expiresDate.getTime()) / 86400000);
    return {
      status: "EXPIRED",
      isFresh: false,
      isStale: true,
      isExpired: true,
      explanation: `Field has expired ${daysElapsed} day(s) ago.`,
    };
  }

  const totalDuration = expiresDate.getTime() - safeFetched.getTime();
  const elapsed = now.getTime() - safeFetched.getTime();
  const daysRemaining = Math.max(0, Math.round((expiresDate.getTime() - now.getTime()) / 86400000));

  if (totalDuration > 0 && elapsed >= 0.75 * totalDuration) {
    return {
      status: "STALE",
      isFresh: false,
      isStale: true,
      isExpired: false,
      explanation: `Field is nearing expiration (${daysRemaining} day(s) remaining).`,
    };
  }

  return {
    status: "FRESH",
    isFresh: true,
    isStale: false,
    isExpired: false,
    explanation: `Field is fresh, expires in ${daysRemaining} day(s).`,
  };
}

/**
 * Computes aggregate freshness status across a collection of field statuses.
 */
export function computeOverallFreshness(
  statuses: (FieldFreshnessStatus | { freshnessStatus: FieldFreshnessStatus })[]
): OverallFreshnessStatus {
  if (statuses.length === 0) {
    return "NOT_ENRICHED";
  }

  const rawStatuses: FieldFreshnessStatus[] = statuses.map((s) =>
    typeof s === "string" ? s : (s as any).freshnessStatus
  );

  if (rawStatuses.every((s) => s === "NOT_ENRICHED")) {
    return "NOT_ENRICHED";
  }

  const hasFreshOrOverride = rawStatuses.some(
    (s) => s === "FRESH" || s === "USER_CORRECTED"
  );
  const hasStaleOrExpired = rawStatuses.some(
    (s) => s === "STALE" || s === "EXPIRED"
  );

  if (hasFreshOrOverride && !hasStaleOrExpired) {
    return "FRESH";
  }

  if (hasStaleOrExpired && !hasFreshOrOverride) {
    return "STALE";
  }

  return "MIXED";
}

