import { prisma } from "../../lib/prisma";

export async function getRbacMetrics() {
  const [
    totalRoles,
    totalPermissions,
    totalRolePermissions,
    totalMemberships,
  ] = await Promise.all([
    prisma.role.count(),
    prisma.permission.count(),
    prisma.rolePermission.count(),
    prisma.organizationMembership.count({
      where: {
        isActive: true,
      },
    }),
  ]);

  return {
    totalRoles,
    totalPermissions,
    totalRolePermissions,
    totalActiveMemberships: totalMemberships,
  };
}

export async function getRoleMetrics() {
  const roles = await prisma.role.findMany({
    include: {
      rolePermissions: true,
      memberships: {
        where: {
          isActive: true,
        },
      },
    },
    orderBy: {
      name: "asc",
    },
  });

  return roles.map((role) => ({
    id: role.id,
    name: role.name,
    totalUsers: role.memberships.length,
    totalPermissions: role.rolePermissions.length,
  }));
}

export async function getPermissionMetrics() {
  const permissions = await prisma.permission.findMany({
    include: {
      rolePermissions: true,
    },
    orderBy: [
      {
        module: "asc",
      },
      {
        key: "asc",
      },
    ],
  });

  return permissions.map((permission) => ({
    id: permission.id,
    key: permission.key,
    name: permission.name,
    module: permission.module,
    action: permission.action,
    assignedRoles: permission.rolePermissions.length,
  }));
}

export async function getOrganizationRoleMetrics(
  organizationId: string
) {
  const memberships =
    await prisma.organizationMembership.findMany({
      where: {
        organizationId,
        isActive: true,
      },
      include: {
        role: true,
      },
    });

  const metrics = new Map<
    string,
    {
      roleId: string;
      roleName: string;
      totalUsers: number;
    }
  >();

  for (const membership of memberships) {
    if (!metrics.has(membership.roleId)) {
      metrics.set(membership.roleId, {
        roleId: membership.role.id,
        roleName: membership.role.name,
        totalUsers: 0,
      });
    }

    metrics.get(membership.roleId)!.totalUsers++;
  }

  return [...metrics.values()];
}