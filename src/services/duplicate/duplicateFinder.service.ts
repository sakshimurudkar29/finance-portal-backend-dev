import {
  Lead,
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
  DuplicateGroup,
  DuplicateLead,
  DuplicateLookup,
  FindLeadDuplicatesInput,
} from "./types";

const leadSelect =
  Prisma.validator<Prisma.LeadSelect>()({
    id: true,
    organizationId: true,
    name: true,
    email: true,
    phone: true,
    company: true,
    city: true,
    source: true,
    status: true,
    assignedToId: true,
    createdAt: true,
    updatedAt: true,
  });
type SelectedLead = Prisma.LeadGetPayload<{ select: typeof leadSelect }>;

function buildWhereClause(
  input: FindLeadDuplicatesInput
): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = {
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
      {
        company: {
          contains: search,
          mode: "insensitive",
        },
      },
    ];
  }

  return where;
}

function toDuplicateLead(
  lead: SelectedLead
): DuplicateLead {
  return {
    id: lead.id,
    organizationId:
      lead.organizationId,
    name: lead.name,
    email: lead.email,
    phone: lead.phone,
    company: lead.company,
    city: lead.city,
    source: lead.source,
    status: lead.status,
    assignedToId:
      lead.assignedToId,
    createdAt:
      lead.createdAt,
    updatedAt:
      lead.updatedAt,
  };
}

async function loadCandidateLeads(
  input: FindLeadDuplicatesInput
): Promise<DuplicateLead[]> {
  const limit = Math.min(
    input.limit ??
      DEFAULT_DUPLICATE_LIMIT,
    MAX_DUPLICATE_LIMIT
  );

  const leads =
    await prisma.lead.findMany({
      where: buildWhereClause(
        input
      ),

      select: leadSelect,

      orderBy: {
        createdAt: "desc",
      },

      take: limit,
    });

  return leads.map(
    toDuplicateLead
  );
}

function buildDuplicateLookup(
  leads: DuplicateLead[]
): DuplicateLookup {
  const lookup =
    createDuplicateLookup();

  for (const lead of leads) {
    const email =
      normalizeEmail(
        lead.email
      );

    if (email) {
      registerEmailDuplicate(
        lookup,
        email,
        lead
      );
    }

    const phone =
      normalizePhone(
        lead.phone
      );

    if (phone) {
      registerPhoneDuplicate(
        lookup,
        phone,
        lead
      );
    }
  }

  return lookup;
}

function buildDuplicateGroups(
  lookup: DuplicateLookup
): DuplicateGroup[] {
  const groups: DuplicateGroup[] = [];

  for (const [, leads] of lookup.email) {
    if (leads.length < 2) {
      continue;
    }

    const sorted = [...leads].sort(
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
      primaryLead: sorted[0],
      duplicates: sorted.slice(1),
      totalRecords:
        sorted.length,
    });
  }

  for (const [, leads] of lookup.phone) {
    if (leads.length < 2) {
      continue;
    }

    const sorted = [...leads].sort(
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
      primaryLead: sorted[0],
      duplicates: sorted.slice(1),
      totalRecords:
        sorted.length,
    });
  }

  groups.sort(
    (a, b) =>
      a.primaryLead.createdAt.getTime() -
      b.primaryLead.createdAt.getTime()
  );

  return groups;
}

export async function findLeadDuplicates(
  input: FindLeadDuplicatesInput
) {
  const leads =
    await loadCandidateLeads(
      input
    );

  const lookup =
    buildDuplicateLookup(
      leads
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