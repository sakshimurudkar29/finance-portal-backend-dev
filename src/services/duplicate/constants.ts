import { LeadActivityType } from "@prisma/client";

/**
 * Duplicate Constants
 */

export const DEFAULT_DUPLICATE_LIMIT = 100;

export const MAX_DUPLICATE_LIMIT = 500;

export const MERGE_BATCH_SIZE = 500;

export const SUPPORTED_DUPLICATE_FIELDS = [
  "email",
  "phone",
] as const;

export const DUPLICATE_REASON = {
  EMAIL: "email",
  PHONE: "phone",
} as const;

export const MERGE_ACTIVITY_TYPE =
  LeadActivityType.UPDATED;

export const MERGE_ACTIVITY_MESSAGE =
  "Merged duplicate lead";

export const ORGANIZATION_ACTIVITY_TYPE =
  "MERGE";

export const ORGANIZATION_ACTIVITY_MESSAGE =
  "Merged duplicate lead";

export const MERGE_SOURCE =
  "LEAD_DUPLICATE_MERGE";

export const MIN_SEARCH_LENGTH = 2;

export const DEFAULT_DUPLICATE_SORT_ORDER =
  "asc";

export const NULLABLE_LEAD_FIELDS = [
  "email",
  "phone",
  "company",
  "city",
  "source",
  "assignedToId",
] as const;

export const MERGE_SUCCESS_MESSAGE =
  "Duplicate lead merged successfully.";