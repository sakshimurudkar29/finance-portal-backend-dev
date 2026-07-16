import { prisma } from "../../lib/prisma";

export async function createAuditLog(
  organizationId: string,
  action: string,
  metadata?: Record<string, any>,
  userId?: string
) {
  return prisma.auditLog.create({
    data: {
      organizationId,
      userId,
      action,
      metadata,
    },
  });
}

export async function getAuditLogs(
  organizationId: string,
  page: number = 1,
  limit: number = 20
) {
  const skip = (page - 1) * limit;

  const [logs, total] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        organizationId,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      skip,
      take: limit,
    }),
    prisma.auditLog.count({
      where: {
        organizationId,
      },
    }),
  ]);

  return {
    logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

export async function getAuditLogById(
  id: string,
  organizationId: string
) {
  return prisma.auditLog.findFirst({
    where: {
      id,
      organizationId,
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });
}