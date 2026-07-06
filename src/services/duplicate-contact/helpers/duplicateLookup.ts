import {
  DuplicateContact,
  DuplicateLookup,
  DuplicateReason,
} from "../types";

export function buildDuplicateKey(
  reason: DuplicateReason,
  value: string
): string {
  return `${reason}:${value}`;
}

export function registerDuplicate(
  map: Map<
    string,
    DuplicateContact[]
  >,
  key: string,
  contact: DuplicateContact
): void {
  const existing = map.get(key);

  if (existing) {
    existing.push(contact);
    return;
  }

  map.set(key, [contact]);
}

export function registerEmailDuplicate(
  lookup: DuplicateLookup,
  email: string,
  contact: DuplicateContact
): void {
  registerDuplicate(
    lookup.email,
    buildDuplicateKey(
      "email",
      email
    ),
    contact
  );
}

export function registerPhoneDuplicate(
  lookup: DuplicateLookup,
  phone: string,
  contact: DuplicateContact
): void {
  registerDuplicate(
    lookup.phone,
    buildDuplicateKey(
      "phone",
      phone
    ),
    contact
  );
}

export function createDuplicateLookup(): DuplicateLookup {
  return {
    email: new Map(),

    phone: new Map(),
  };
}

export function getDuplicateEntries(
  map: Map<
    string,
    DuplicateContact[]
  >
): Array<
  [string, DuplicateContact[]]
> {
  return [...map.entries()].filter(
    ([, contacts]) =>
      contacts.length > 1
  );
}

export function hasDuplicates(
  lookup: DuplicateLookup
): boolean {
  return (
    getDuplicateEntries(
      lookup.email
    ).length > 0 ||
    getDuplicateEntries(
      lookup.phone
    ).length > 0
  );
}

export function countDuplicateGroups(
  lookup: DuplicateLookup
): number {
  return (
    getDuplicateEntries(
      lookup.email
    ).length +
    getDuplicateEntries(
      lookup.phone
    ).length
  );
}