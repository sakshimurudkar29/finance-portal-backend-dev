import { prisma } from "../../lib/prisma";

export async function bulkAssignPermissions(
  roleIds: string[],
  permissionKeys: string[]
) {
  const permissions =
    await prisma.permission.findMany({
      where: {
        key: {
          in: permissionKeys,
        },
      },
      select: {
        id: true,
      },
    });

  const data = [];

  for (const roleId of roleIds) {
    for (const permission of permissions) {
      data.push({
        roleId,
        permissionId:
          permission.id,
      });
    }
  }

  await prisma.rolePermission.createMany({
    data,
    skipDuplicates: true,
  });

  return {
    success: true,
    assigned:
      data.length,
  };
}

export async function bulkRemovePermissions(
  roleIds: string[],
  permissionKeys: string[]
) {
  const permissions =
    await prisma.permission.findMany({
      where: {
        key: {
          in: permissionKeys,
        },
      },
      select: {
        id: true,
      },
    });

  await prisma.rolePermission.deleteMany({
    where: {
      roleId: {
        in: roleIds,
      },
      permissionId: {
        in:
          permissions.map(
            (
              permission
            ) =>
              permission.id
          ),
      },
    },
  });

  return {
    success: true,
  };
}