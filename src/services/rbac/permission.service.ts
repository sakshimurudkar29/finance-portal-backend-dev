import { prisma } from "../../lib/prisma";

export async function getUserPermissions(userId: string) {
  const membership = await prisma.organizationMembership.findFirst({
    where: {
      userId,
      isActive: true,
    },
    include: {
      role: {
        include: {
          rolePermissions: {
            include: {
              permission: true,
            },
          },
        },
      },
    },
  });

  if (!membership) {
    return [];
  }

  return membership.role.rolePermissions.map(
    (item) => item.permission.key
  );
}

export async function hasPermission(
  userId: string,
  permission: string
) {
  const permissions = await getUserPermissions(userId);

  return permissions.includes(permission);
}

export async function hasAnyPermission(
  userId: string,
  permissions: string[]
) {
  const userPermissions = await getUserPermissions(
    userId
  );

  return permissions.some((permission) =>
    userPermissions.includes(permission)
  );
}

export async function hasAllPermissions(
  userId: string,
  permissions: string[]
) {
  const userPermissions = await getUserPermissions(
    userId
  );

  return permissions.every((permission) =>
    userPermissions.includes(permission)
  );
}

export async function getRolePermissions(
  roleId: string
) {
  const role = await prisma.role.findUnique({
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
    return [];
  }

  return role.rolePermissions.map(
    (item) => item.permission
  );
}

export async function getPermissionModules(
  userId: string
) {
  const permissions = await getUserPermissions(
    userId
  );

  return [
    ...new Set(
      permissions.map((permission) =>
        permission.split(".")[0]
      )
    ),
  ];
}

export async function getPermissionMap(
  userId: string
) {
  const permissions = await getUserPermissions(
    userId
  );

  return permissions.reduce(
    (acc, permission) => {
      acc[permission] = true;
      return acc;
    },
    {} as Record<string, boolean>
  );
}

export async function getRolePermissionMap(
  roleId: string
) {
  const permissions =
    await getRolePermissions(roleId);

  return permissions.reduce(
    (acc, permission) => {
      acc[permission.key] = true;
      return acc;
    },
    {} as Record<string, boolean>
  );
}