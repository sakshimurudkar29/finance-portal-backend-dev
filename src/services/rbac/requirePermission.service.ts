import { getCachedPermissions } from "./permissionCache.service";

export async function hasPermission(
  userId: string,
  organizationId: string,
  permission: string
) {
  const permissions = await getCachedPermissions(
    userId,
    organizationId
  );

  return permissions.includes(permission);
}

export async function hasAnyPermission(
  userId: string,
  organizationId: string,
  permissions: string[]
) {
  const userPermissions =
    await getCachedPermissions(
      userId,
      organizationId
    );

  return permissions.some((permission) =>
    userPermissions.includes(permission)
  );
}

export async function hasAllPermissions(
  userId: string,
  organizationId: string,
  permissions: string[]
) {
  const userPermissions =
    await getCachedPermissions(
      userId,
      organizationId
    );

  return permissions.every((permission) =>
    userPermissions.includes(permission)
  );
}

export async function getUserPermissions(
  userId: string,
  organizationId: string
) {
  return getCachedPermissions(
    userId,
    organizationId
  );
}