import {
  DuplicateLead,
  DuplicateLookup,
  DuplicateReason,
} from "../types";

import {
  DUPLICATE_REASON,
} from "../constants";

/**
 * Duplicate Lookup Helpers
 */

export function buildDuplicateKey(
  reason: DuplicateReason,
  value: string
): string {
  return `${reason}:${value}`;
}

export function registerDuplicate(
  map: Map<string, DuplicateLead[]>,
  key: string,
  lead: DuplicateLead
): void {
  const existing = map.get(key);

  if (existing) {
    existing.push(lead);
    return;
  }

  map.set(key, [lead]);
}

export function registerEmailDuplicate(
  lookup: DuplicateLookup,
  email: string,
  lead: DuplicateLead
): void {
  registerDuplicate(
    lookup.email,
    buildDuplicateKey(
      DUPLICATE_REASON.EMAIL,
      email
    ),
    lead
  );
}

export function registerPhoneDuplicate(
  lookup: DuplicateLookup,
  phone: string,
  lead: DuplicateLead
): void {
  registerDuplicate(
    lookup.phone,
    buildDuplicateKey(
      DUPLICATE_REASON.PHONE,
      phone
    ),
    lead
  );
}

export function createDuplicateLookup(): DuplicateLookup {
  return {
    email: new Map(),

    phone: new Map(),
  };
}

export function getDuplicateEntries(
  map: Map<string, DuplicateLead[]>
): Array<[string, DuplicateLead[]]> {
  return [...map.entries()].filter(
    ([, leads]) => leads.length > 1
  );
}

export function hasDuplicates(
  lookup: DuplicateLookup
): boolean {
  return (
    getDuplicateEntries(lookup.email).length > 0 ||
    getDuplicateEntries(lookup.phone).length > 0
  );
}

export function countDuplicateGroups(
  lookup: DuplicateLookup
): number {
  return (
    getDuplicateEntries(lookup.email).length +
    getDuplicateEntries(lookup.phone).length
  );
}