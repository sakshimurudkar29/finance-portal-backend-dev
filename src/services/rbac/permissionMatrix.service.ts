import { prisma } from "../../lib/prisma";

export async function getPermissionMatrix() {
  const roles = await prisma.role.findMany({
    include: {
      rolePermissions: {
        include: {
          permission: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const permissions =
    await prisma.permission.findMany({
      orderBy: [
        {
          module: "asc",
        },
        {
          action: "asc",
        },
      ],
    });

  return {
    roles: roles.map((role) => ({
      id: role.id,
      name: role.name,
      description: role.description,
      permissions:
        role.rolePermissions.map(
          (mapping) =>
            mapping.permission.key
        ),
    })),
    permissions,
  };
}

export async function getRolePermissionMatrix(
  roleId: string
) {
  const role =
    await prisma.role.findUnique({
      where: {
        id: roleId,
      },
      include: {
        rolePermissions: {
          include: {
            permission: true,
          },
        },
      },
    });

  if (!role) {
    return null;
  }

  return {
    id: role.id,
    name: role.name,
    description:
      role.description,
    permissions:
      role.rolePermissions.map(
        (mapping) =>
          mapping.permission.key
      ),
  };
}

export async function updateRolePermissionMatrix(
  roleId: string,
  permissions: string[]
) {
  const role =
    await prisma.role.findUnique({
      where: {
        id: roleId,
      },
    });

  if (!role) {
    return null;
  }

  const permissionRecords =
    await prisma.permission.findMany({
      where: {
        key: {
          in: permissions,
        },
      },
    });

  await prisma.rolePermission.deleteMany({
    where: {
      roleId,
    },
  });

  if (
    permissionRecords.length
  ) {
    await prisma.rolePermission.createMany({
      data:
        permissionRecords.map(
          (permission) => ({
            roleId,
            permissionId:
              permission.id,
          })
        ),
      skipDuplicates: true,
    });
  }

  return getRolePermissionMatrix(
    roleId
  );
}