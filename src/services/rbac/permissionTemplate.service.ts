import { prisma } from "../../lib/prisma";

export async function getPermissionTemplates() {
  const roles =
    await prisma.role.findMany({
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

  return roles.map(
    (role) => ({
      id: role.id,
      name: role.name,
      description:
        role.description,
      permissions:
        role.rolePermissions.map(
          (
            mapping
          ) =>
            mapping.permission.key
        ),
    })
  );
}

export async function applyPermissionTemplate(
  sourceRoleId: string,
  targetRoleId: string
) {
  const sourceRole =
    await prisma.role.findUnique({
      where: {
        id: sourceRoleId,
      },
      include: {
        rolePermissions: true,
      },
    });

  if (!sourceRole) {
    return null;
  }

  await prisma.rolePermission.deleteMany({
    where: {
      roleId:
        targetRoleId,
    },
  });

  if (
    sourceRole.rolePermissions.length
  ) {
    await prisma.rolePermission.createMany({
      data:
        sourceRole.rolePermissions.map(
          (
            permission
          ) => ({
            roleId:
              targetRoleId,
            permissionId:
              permission.permissionId,
          })
        ),
      skipDuplicates: true,
    });
  }

  return prisma.role.findUnique({
    where: {
      id:
        targetRoleId,
    },
    include: {
      rolePermissions: {
        include: {
          permission: true,
        },
      },
    },
  });
}