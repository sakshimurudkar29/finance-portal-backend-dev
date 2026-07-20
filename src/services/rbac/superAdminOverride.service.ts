import { prisma } from "../../lib/prisma";
import { getCachedPermissions } from "./permissionCache.service";

const SUPER_ADMIN_ROLE = "SUPER_ADMIN";

export async function isSuperAdmin(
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
      include: {
        role: true,
      },
    });

  if (!membership) {
    return false;
  }

  return membership.role.name === SUPER_ADMIN_ROLE;
}

export async function canAccessPermission(
  userId: string,
  organizationId: string,
  permission: string
) {
  const superAdmin = await isSuperAdmin(
    userId,
    organizationId
  );

  if (superAdmin) {
    return true;
  }

  const permissions =
    await getCachedPermissions(
      userId,
      organizationId
    );

  return permissions.includes(permission);
}

export async function canAccessAnyPermission(
  userId: string,
  organizationId: string,
  permissions: string[]
) {
  const superAdmin = await isSuperAdmin(
    userId,
    organizationId
  );

  if (superAdmin) {
    return true;
  }

  const userPermissions =
    await getCachedPermissions(
      userId,
      organizationId
    );

  return permissions.some((permission) =>
    userPermissions.includes(permission)
  );
}

export async function canAccessAllPermissions(
  userId: string,
  organizationId: string,
  permissions: string[]
) {
  const superAdmin = await isSuperAdmin(
    userId,
    organizationId
  );

  if (superAdmin) {
    return true;
  }

  const userPermissions =
    await getCachedPermissions(
      userId,
      organizationId
    );

  return permissions.every((permission) =>
    userPermissions.includes(permission)
  );
}