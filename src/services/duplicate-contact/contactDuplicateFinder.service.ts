import {
  Prisma,
} from "@prisma/client";

import { prisma } from "../../lib/prisma";

import {
  DEFAULT_DUPLICATE_LIMIT,
  DEFAULT_DUPLICATE_SORT_ORDER,
  MAX_DUPLICATE_LIMIT,
  MIN_SEARCH_LENGTH,
} from "./constants";

import {
  normalizeEmail,
  normalizePhone,
  normalizeString,
} from "./helpers/normalization";

import {
  createDuplicateLookup,
  registerEmailDuplicate,
  registerPhoneDuplicate,
} from "./helpers/duplicateLookup";

import {
  DuplicateContact,
  DuplicateGroup,
  DuplicateLookup,
  FindContactDuplicatesInput,
} from "./types";

const contactSelect =
  Prisma.validator<Prisma.ContactSelect>()({
    id: true,
    organizationId: true,
    name: true,
    email: true,
    phone: true,
    companyId: true,
    clientId: true,
    createdAt: true,
    updatedAt: true,
  });

function buildWhereClause(
  input: FindContactDuplicatesInput
): Prisma.ContactWhereInput {
  const where: Prisma.ContactWhereInput = {
    organizationId:
      input.organizationId,
  };

  const search =
    normalizeString(input.search);

  if (
    search &&
    search.length >=
      MIN_SEARCH_LENGTH
  ) {
    where.OR = [
      {
        name: {
          contains: search,
          mode: "insensitive",
        },
      },
      {
        email: {
          contains: search,
          mode: "insensitive",
        },
      },
      {
        phone: {
          contains: search,
        },
      },
    ];
  }

  return where;
}

function toDuplicateContact(
  contact: Prisma.ContactGetPayload<{ select: typeof contactSelect }>
): DuplicateContact {
  return {
    id: contact.id,
    organizationId:
      contact.organizationId,
    name: contact.name,
    email: contact.email,
    phone: contact.phone,
    companyId:
      contact.companyId,
    clientId:
      contact.clientId,
    createdAt:
      contact.createdAt,
    updatedAt:
      contact.updatedAt,
  };
}

//part 2
async function loadCandidateContacts(
  input: FindContactDuplicatesInput
): Promise<DuplicateContact[]> {
  const limit = Math.min(
    input.limit ??
      DEFAULT_DUPLICATE_LIMIT,
    MAX_DUPLICATE_LIMIT
  );

  const contacts =
    await prisma.contact.findMany({
      where: buildWhereClause(
        input
      ),

      select: contactSelect,

      orderBy: {
        createdAt:
          DEFAULT_DUPLICATE_SORT_ORDER,
      },

      take: limit,
    });

  return contacts.map(
    toDuplicateContact
  );
}

function buildDuplicateLookup(
  contacts: DuplicateContact[]
): DuplicateLookup {
  const lookup =
    createDuplicateLookup();

  for (const contact of contacts) {
    const email =
      normalizeEmail(
        contact.email
      );

    if (email) {
      registerEmailDuplicate(
        lookup,
        email,
        contact
      );
    }

    const phone =
      normalizePhone(
        contact.phone
      );

    if (phone) {
      registerPhoneDuplicate(
        lookup,
        phone,
        contact
      );
    }
  }

  return lookup;
}

//part 3
function buildDuplicateGroups(
  lookup: DuplicateLookup
): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];

  for (const [, contacts] of lookup.email) {
    if (contacts.length < 2) {
      continue;
    }

    const sorted = [...contacts].sort(
      (a, b) =>
        a.createdAt.getTime() -
        b.createdAt.getTime()
    );

    groups.push({
      value:
        normalizeEmail(
          sorted[0].email
        )!,
      reason: "email",
      primaryContact:
        sorted[0],
      duplicates:
        sorted.slice(1),
      totalRecords:
        sorted.length,
    });
  }

  for (const [, contacts] of lookup.phone) {
    if (contacts.length < 2) {
      continue;
    }

    const sorted = [...contacts].sort(
      (a, b) =>
        a.createdAt.getTime() -
        b.createdAt.getTime()
    );

    groups.push({
      value:
        normalizePhone(
          sorted[0].phone
        )!,
      reason: "phone",
      primaryContact:
        sorted[0],
      duplicates:
        sorted.slice(1),
      totalRecords:
        sorted.length,
    });
  }

  groups.sort(
    (a, b) =>
      a.primaryContact.createdAt.getTime() -
      b.primaryContact.createdAt.getTime()
  );

  return groups;
}

export async function findContactDuplicates(
  input: FindContactDuplicatesInput
) {
  const contacts =
    await loadCandidateContacts(
      input
    );

  const lookup =
    buildDuplicateLookup(
      contacts
    );

  const groups =
    buildDuplicateGroups(
      lookup
    );

  const limit = Math.min(
    input.limit ??
      DEFAULT_DUPLICATE_LIMIT,
    MAX_DUPLICATE_LIMIT
  );

  return {
    data: groups.slice(
      0,
      limit
    ),

    pagination: {
      total: groups.length,

      returned: Math.min(
        groups.length,
        limit
      ),

      limit,

      hasMore:
        groups.length > limit,
    },
  };
}
