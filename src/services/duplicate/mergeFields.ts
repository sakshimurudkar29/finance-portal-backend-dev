import {
  Lead,
  Prisma,
} from "@prisma/client";

import {
  NullableLeadField,
} from "./types";

/**
 * Lead Field Merge Helpers
 */

const NULLABLE_FIELDS: readonly NullableLeadField[] = [
  "email",
  "phone",
  "company",
  "city",
  "source",
  "assignedToId",
];

function isEmpty(
  value: unknown
): boolean {
  if (
    value === null ||
    value === undefined
  ) {
    return true;
  }

  if (typeof value === "string") {
    return value.trim().length === 0;
  }

  return false;
}

function mergeNullableValue<T>(
  primary: T,
  duplicate: T
): T {
  return isEmpty(primary)
    ? duplicate
    : primary;
}

export function mergeNullableFields(
  primaryLead: Lead,
  duplicateLead: Lead
): Prisma.LeadUncheckedUpdateInput {
  const updateData: Prisma.LeadUncheckedUpdateInput = {};

  for (const field of NULLABLE_FIELDS) {
    const mergedValue = mergeNullableValue(
      primaryLead[field],
      duplicateLead[field]
    );

    if (mergedValue !== primaryLead[field]) {
      updateData[field] = mergedValue;
    }
  }

  return updateData;
}

export function buildLeadMergePayload(
  primaryLead: Lead,
  duplicateLead: Lead
): Prisma.LeadUncheckedUpdateInput {
  return mergeNullableFields(
    primaryLead,
    duplicateLead
  );
}