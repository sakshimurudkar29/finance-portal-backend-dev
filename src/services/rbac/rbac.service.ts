import { prisma } from "../../lib/prisma";
import {
  getPermissionMap,
  getRolePermissions,
} from "./permission.service";

export async function getUserRbacProfile(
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
        organization: true,
      },
    });

  if (!membership) {
    return null;
  }

  const permissions =
    await getPermissionMap(userId);

  return {
    userId,
    organizationId:
      membership.organizationId,
    organization:
      membership.organization.name,
    role: {
      id: membership.role.id,
      name: membership.role.name,
      description:
        membership.role.description,
    },
    permissions,
  };
}

export async function getRoleMatrix() {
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

  return roles.map((role) => ({
    id: role.id,
    name: role.name,
    description: role.description,
    permissions:
      role.rolePermissions.map(
        (mapping) =>
          mapping.permission.key
      ),
  }));
}

export async function getRoleDetails(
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
    return null;
  }

  return {
    id: role.id,
    name: role.name,
    description: role.description,
    permissions:
      role.rolePermissions.map(
        (mapping) =>
          mapping.permission
      ),
  };
}

export async function getModules(
  userId: string
) {
  const permissions =
    await getPermissionMap(userId);

  return [
    ...new Set(
      Object.keys(permissions).map(
        (permission) =>
          permission.split(".")[0]
      )
    ),
  ];
}

export async function getRoleModules(
  roleId: string
) {
  const permissions =
    await getRolePermissions(roleId);

  return [
    ...new Set(
      permissions.map(
        (permission) =>
          permission.key.split(".")[0]
      )
    ),
  ];
}

export async function getVisibleModules(
  userId: string
) {
  const modules = await getModules(
    userId
  );

  return modules.map((module) => ({
    module,
    visible: true,
  }));
}