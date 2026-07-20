import { prisma } from "../../lib/prisma";

const permissionCache = new Map<
  string,
  {
    permissions: string[];
    expiresAt: number;
  }
>();

const CACHE_TTL = 5 * 60 * 1000;

export async function getCachedPermissions(
  userId: string,
  organizationId: string
) {
  const cacheKey = `${organizationId}:${userId}`;
  const cached = permissionCache.get(cacheKey);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.permissions;
  }

  const membership =
    await prisma.organizationMembership.findFirst({
      where: {
        userId,
        organizationId,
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
    permissionCache.delete(cacheKey);
    return [];
  }

  const permissions =
    membership.role.rolePermissions.map(
      (item) => item.permission.key
    );

  permissionCache.set(cacheKey, {
    permissions,
    expiresAt: Date.now() + CACHE_TTL,
  });

  return permissions;
}

export function invalidatePermissionCache(
  userId: string,
  organizationId: string
) {
  permissionCache.delete(
    `${organizationId}:${userId}`
  );
}

export function invalidateOrganizationPermissionCache(
  organizationId: string
) {
  for (const key of permissionCache.keys()) {
    if (key.startsWith(`${organizationId}:`)) {
      permissionCache.delete(key);
    }
  }
}

export function clearPermissionCache() {
  permissionCache.clear();
}

export function getPermissionCacheStats() {
  const now = Date.now();

  let activeEntries = 0;
  let expiredEntries = 0;

  for (const value of permissionCache.values()) {
    if (value.expiresAt > now) {
      activeEntries++;
    } else {
      expiredEntries++;
    }
  }

  return {
    totalEntries: permissionCache.size,
    activeEntries,
    expiredEntries,
    ttl: CACHE_TTL,
  };
}