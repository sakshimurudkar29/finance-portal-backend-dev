import { Prisma, LeadStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { leadAccessWhere } from "./permissionService";
import {
  SearchLeadInput,
  AdvancedFilterInput,
  SaveLeadViewInput,
  UpdateLeadViewInput,
} from "../validators/lead.validator";

export function buildSearchWhere(
  organizationId: string,
  input: SearchLeadInput
): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = {
    organizationId,
  };

  if (input.q) {
    where.OR = [
      {
        name: {
          contains: input.q,
          mode: "insensitive",
        },
      },
      {
        email: {
          contains: input.q,
          mode: "insensitive",
        },
      },
      {
        phone: {
          contains: input.q,
          mode: "insensitive",
        },
      },
      {
        company: {
          contains: input.q,
          mode: "insensitive",
        },
      },
      {
        city: {
          contains: input.q,
          mode: "insensitive",
        },
      },
      {
        source: {
          contains: input.q,
          mode: "insensitive",
        },
      },
    ];
  }

  return where;
}

export function buildFilterWhere(
  organizationId: string,
  input: AdvancedFilterInput
): Prisma.LeadWhereInput {
  const where: Prisma.LeadWhereInput = {
    organizationId,
  };

  if (input.status) {
    where.status = input.status;
  }

  if (input.source) {
    where.source = input.source;
  }

  if (input.city) {
    where.city = input.city;
  }

  if (input.company) {
    where.company = {
      contains: input.company,
      mode: "insensitive",
    };
  }

  if (input.email) {
    where.email = {
      contains: input.email,
      mode: "insensitive",
    };
  }

  if (input.phone) {
    where.phone = {
      contains: input.phone,
      mode: "insensitive",
    };
  }

  if (input.assignedToId) {
    where.assignedToId = input.assignedToId;
  }

  if (input.tags) {
    const labels = input.tags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);

    if (labels.length) {
      where.tags = {
        some: {
          label: {
            in: labels,
          },
        },
      };
    }
  }

  if (input.createdFrom || input.createdTo) {
    where.createdAt = {};

    if (input.createdFrom) {
      where.createdAt.gte = new Date(input.createdFrom);
    }

    if (input.createdTo) {
      where.createdAt.lte = new Date(input.createdTo);
    }
  }

  if (input.updatedFrom || input.updatedTo) {
    where.updatedAt = {};

    if (input.updatedFrom) {
      where.updatedAt.gte = new Date(input.updatedFrom);
    }

    if (input.updatedTo) {
      where.updatedAt.lte = new Date(input.updatedTo);
    }
  }

  return where;
}

export function buildOrderBy(
  sortBy: string,
  sortOrder: "asc" | "desc"
): Prisma.LeadOrderByWithRelationInput[] {
  return [
    {
      [sortBy]: sortOrder,
    },
    {
      id: sortOrder,
    },
  ];
}

export function buildPagination(
  cursor: string | undefined,
  limit: number
) {
  return {
    take: limit + 1,
    ...(cursor && {
      cursor: {
        id: cursor,
      },
      skip: 1,
    }),
  };
}

export function buildPaginationResponse<T>(
  rows: T[],
  limit: number,
  getCursor: (row: T) => string
) {
  let nextCursor: string | null = null;

  if (rows.length > limit) {
    const next = rows.pop();

    nextCursor = next
      ? getCursor(next)
      : null;
  }

  return {
    data: rows,
    pagination: {
      limit,
      nextCursor,
      hasNext: nextCursor !== null,
    },
  };
}

//part 2
export async function searchLeads(
  organizationId: string,
  input: SearchLeadInput
) {
  const where = buildSearchWhere(
    organizationId,
    input
  );

  const leads = await prisma.lead.findMany({
    where,

    ...buildPagination(
      input.cursor,
      input.limit
    ),

    orderBy: buildOrderBy(
      input.sortBy,
      input.sortOrder
    ),

    include: {
      tags: true,

      assignedTo: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return buildPaginationResponse(
    leads,
    input.limit,
    (lead) => lead.id
  );
}

export async function advancedLeadFilters(
  organizationId: string,
  input: AdvancedFilterInput
) {
  const where = buildFilterWhere(
    organizationId,
    input
  );

  const leads = await prisma.lead.findMany({
    where,

    ...buildPagination(
      input.cursor,
      input.limit
    ),

    orderBy: buildOrderBy(
      input.sortBy,
      input.sortOrder
    ),

    include: {
      tags: true,

      assignedTo: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return buildPaginationResponse(
    leads,
    input.limit,
    (lead) => lead.id
  );
}

//part 3
export async function createSavedView(
  organizationId: string,
  userId: string,
  input: SaveLeadViewInput
) {
  return prisma.savedFilter.create({
    data: {
      organizationId,
      userId,
      name: input.name,
      filterJson: input.filterJson,
      isShared: input.isShared,
    },
  });
}

export async function listSavedViews(
  organizationId: string,
  userId: string,
  isShared?: boolean
) {
  const where: Prisma.SavedFilterWhereInput = {
    organizationId,
  };

  if (typeof isShared === "boolean") {
    where.isShared = isShared;
  } else {
    where.OR = [
      {
        userId,
      },
      {
        isShared: true,
      },
    ];
  }

  return prisma.savedFilter.findMany({
    where,
    orderBy: {
      createdAt: "desc",
    },
  });
}

export async function updateSavedView(
  organizationId: string,
  userId: string,
  viewId: string,
  input: UpdateLeadViewInput
) {
  const existing = await prisma.savedFilter.findFirst({
    where: {
      id: viewId,
      organizationId,
      userId,
    },
  });

  if (!existing) {
    throw new Error("Saved view not found.");
  }

  return prisma.savedFilter.update({
    where: {
      id: viewId,
    },
    data: {
      ...(input.name !== undefined && {
        name: input.name,
      }),
      ...(input.filterJson !== undefined && {
        filterJson: input.filterJson,
      }),
      ...(input.isShared !== undefined && {
        isShared: input.isShared,
      }),
    },
  });
}

export async function deleteSavedView(
  organizationId: string,
  userId: string,
  viewId: string
) {
  const existing = await prisma.savedFilter.findFirst({
    where: {
      id: viewId,
      organizationId,
      userId,
    },
  });

  if (!existing) {
    throw new Error("Saved view not found.");
  }

  await prisma.savedFilter.delete({
    where: {
      id: viewId,
    },
  });

  return {
    success: true,
  };
}

export async function applySavedView(
  organizationId: string,
  userId: string,
  viewId: string
) {
  const savedView = await prisma.savedFilter.findFirst({
    where: {
      id: viewId,
      organizationId,
      OR: [
        {
          userId,
        },
        {
          isShared: true,
        },
      ],
    },
  });

  if (!savedView) {
    throw new Error("Saved view not found.");
  }

  const filter =
    savedView.filterJson as AdvancedFilterInput;

  return advancedLeadFilters(
    organizationId,
    {
      ...filter,
      cursor: undefined,
    }
  );
}

export async function getLeadById(
  organizationId: string,
  userId: string,
  role: string,
  leadId: string
) {
  return prisma.lead.findFirst({
    where: {
      ...leadAccessWhere({
        organizationId,
        userId,
        role,
      }),
      id: leadId,
    },

    include: {
      tags: true,

      notes: {
        orderBy: {
          createdAt: "desc",
        },
      },

      activities: {
        orderBy: {
          createdAt: "desc",
        },
      },

      statusHistory: {
        orderBy: {
          changedAt: "desc",
        },
      },

      assignments: {
        orderBy: {
          assignedAt: "desc",
        },
      },

      assignedTo: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },

      deals: {
        select: {
          id: true,
          name: true,
          stage: true,
          amount: true,
          currency: true,
          closeDate: true,
          createdAt: true,
        },
        orderBy: {
          createdAt: "desc",
        },
      },

      followUps: {
        orderBy: {
          createdAt: "desc",
        },
        include: {
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },

      reminders: {
        orderBy: {
          dueAt: "asc",
        },
      },

      meetings: {
        orderBy: {
          createdAt: "desc",
        },
      },

      tasks: {
        orderBy: {
          createdAt: "desc",
        },
      },

      emails: {
        orderBy: {
          createdAt: "desc",
        },
      },

      whatsappConversations: {
        orderBy: {
          createdAt: "desc",
        },
      },
    },
  });
}