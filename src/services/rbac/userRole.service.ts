import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

export async function assignRoleToUser(
  userId: string,
  roleId: string
) {
  const user =
    await prisma.user.findUnique({
      where: {
        id: userId,
      },
    });

  if (!user) {
    throw AppError.notFound(
      "User not found."
    );
  }

  const role =
    await prisma.role.findUnique({
      where: {
        id: roleId,
      },
    });

  if (!role) {
    throw AppError.notFound(
      "Role not found."
    );
  }

  await prisma.user.update({
    where: {
      id: userId,
    },
    data: {
      roleId,
    },
  });

  if (
    user.organizationId
  ) {
    await prisma.organizationMembership.upsert(
      {
        where: {
          organizationId_userId: {
            organizationId:
              user.organizationId,
            userId,
          },
        },
        update: {
          roleId,
        },
        create: {
          organizationId:
            user.organizationId,
          userId,
          roleId,
        },
      }
    );
  }

  return prisma.user.findUnique(
    {
      where: {
        id: userId,
      },
      include: {
        role: true,
      },
    }
  );
}

export async function getUserRole(
  userId: string
) {
  const user =
    await prisma.user.findUnique({
      where: {
        id: userId,
      },
      include: {
        role: true,
      },
    });

  if (!user) {
    throw AppError.notFound(
      "User not found."
    );
  }

  return {
    userId:
      user.id,
    role:
      user.role,
  };
}

export async function getUsersByRole(
  roleId: string
) {
  return prisma.user.findMany({
    where: {
      roleId,
    },
    include: {
      role: true,
    },
    orderBy: {
      createdAt:
        "desc",
    },
  });
}