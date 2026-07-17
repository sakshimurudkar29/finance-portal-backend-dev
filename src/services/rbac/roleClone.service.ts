import { prisma } from "../../lib/prisma";

export async function cloneRole(
  sourceRoleId: string,
  name: string,
  description?: string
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

  const role =
    await prisma.role.create({
      data: {
        name,
        description,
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
              role.id,
            permissionId:
              permission.permissionId,
          })
        ),
      skipDuplicates: true,
    });
  }

  return prisma.role.findUnique({
    where: {
      id: role.id,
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