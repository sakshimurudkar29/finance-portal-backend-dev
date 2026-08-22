import { prisma } from "../../lib/prisma";

export async function assignUserRole(
  userId: string,
  organizationId: string,
  roleId: string
) {
  const membership =
    await prisma.organizationMembership.findFirst({
      where: {
        userId,
        organizationId,
      },
    });

  if (!membership) {
    return null;
  }

  await prisma.organizationMembership.update({
    where: {
      id: membership.id,
    },
    data: {
      roleId,
      isActive: true,
    },
  });

  return prisma.organizationMembership.findUnique({
    where: {
      id: membership.id,
    },
    include: {
      user: true,
      role: true,
      organization: true,
    },
  });
}

export async function changeUserRole(
  userId: string,
  organizationId: string,
  roleId: string
) {
  return assignUserRole(
    userId,
    organizationId,
    roleId
  );
}

export async function removeUserRole(
  userId: string,
  organizationId: string
) {
  const membership =
    await prisma.organizationMembership.findFirst({
      where: {
        userId,
        organizationId,
        isActive: true,
      },
    });

  if (!membership) {
    return null;
  }

  await prisma.organizationMembership.update({
    where: {
      id: membership.id,
    },
    data: {
      isActive: false,
    },
  });

  return {
    success: true,
  };
}

export async function getUserRoles(
  userId: string,
  organizationId: string
) {
  return prisma.organizationMembership.findMany({
    where: {
      userId,
      organizationId,
    },
    include: {
      role: true,
      organization: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });
}