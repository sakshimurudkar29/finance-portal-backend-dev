import { prisma } from "../../lib/prisma";

export async function getRolesOverview(
  organizationId: string
) {
  const roles = await prisma.role.findMany({
    include: {
      rolePermissions: {
        include: {
          permission: true,
        },
      },
      memberships: {
        where: {
          isActive: true,
          organizationId,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          organization: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  return roles.map((role) => ({
    id: role.id,
    name: role.name,
    description: role.description,
    totalUsers: role.memberships.length,
    totalPermissions: role.rolePermissions.length,
    permissions: role.rolePermissions.map((mapping) => ({
      id: mapping.permission.id,
      key: mapping.permission.key,
      name: mapping.permission.name,
      module: mapping.permission.module,
      action: mapping.permission.action,
    })),
    users: role.memberships.map((membership) => ({
      id: membership.user.id,
      name: membership.user.name,
      email: membership.user.email,
      organizationId: membership.organization.id,
      organizationName: membership.organization.name,
    })),
  }));
}

export async function getRoleOverview(
  roleId: string,
  organizationId: string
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
      memberships: {
        where: {
          isActive: true,
          organizationId,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          organization: {
            select: {
              id: true,
              name: true,
            },
          },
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
    description: role.description,
    totalUsers: role.memberships.length,
    totalPermissions: role.rolePermissions.length,
    permissions: role.rolePermissions.map((mapping) => ({
      id: mapping.permission.id,
      key: mapping.permission.key,
      name: mapping.permission.name,
      module: mapping.permission.module,
      action: mapping.permission.action,
    })),
    users: role.memberships.map((membership) => ({
      id: membership.user.id,
      name: membership.user.name,
      email: membership.user.email,
      organizationId: membership.organization.id,
      organizationName: membership.organization.name,
    })),
  };
}

export async function getRoleUsers(
  roleId: string,
  organizationId: string
) {
  const role = await prisma.role.findUnique({
    where: {
      id: roleId,
    },
    include: {
      memberships: {
        where: {
          isActive: true,
          organizationId,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          organization: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
  });

  if (!role) {
    return null;
  }

  return role.memberships.map((membership) => ({
    id: membership.user.id,
    name: membership.user.name,
    email: membership.user.email,
    organizationId: membership.organization.id,
    organizationName: membership.organization.name,
  }));
}

export async function getRoleStatistics(
  organizationId: string
) {
  const roles = await prisma.role.findMany({
    include: {
      rolePermissions: true,
      memberships: {
        where: {
          isActive: true,
          organizationId,
        },
      },
    },
  });

  return roles.map((role) => ({
    id: role.id,
    name: role.name,
    totalUsers: role.memberships.length,
    totalPermissions: role.rolePermissions.length,
  }));
}