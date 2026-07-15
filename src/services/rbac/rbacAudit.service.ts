import { prisma } from "../../lib/prisma";
import { PERMISSIONS } from "../../shared/constants/permissions";
import { DEFAULT_ROLE_PERMISSIONS } from "../../shared/constants/defaultRolePermissions";

export async function auditRbac() {
  const dbPermissions = await prisma.permission.findMany({
    select: {
      id: true,
      key: true,
    },
  });

  const dbRoles = await prisma.role.findMany({
    select: {
      id: true,
      name: true,
      rolePermissions: {
        include: {
          permission: true,
        },
      },
    },
  });

  const permissionKeys = new Set(
    dbPermissions.map((permission) => permission.key)
  );

  const missingPermissions = Object.values(PERMISSIONS).filter(
    (permission) => !permissionKeys.has(permission)
  );

  const duplicatePermissions = dbPermissions
    .map((permission) => permission.key)
    .filter(
      (permission, index, array) =>
        array.indexOf(permission) !== index
    );

  const missingRoles = Object.keys(
    DEFAULT_ROLE_PERMISSIONS
  ).filter(
    (role) =>
      !dbRoles.some(
        (dbRole) => dbRole.name === role
      )
  );

  const invalidMappings = [];

  for (const role of dbRoles) {
    const expectedPermissions =
      DEFAULT_ROLE_PERMISSIONS[
        role.name as keyof typeof DEFAULT_ROLE_PERMISSIONS
      ] ?? [];

    const assignedPermissions =
      role.rolePermissions.map(
        (mapping) => mapping.permission.key
      );

    const missingRolePermissions =
      expectedPermissions.filter(
        (permission) =>
          !assignedPermissions.includes(permission)
      );

    if (missingRolePermissions.length > 0) {
      invalidMappings.push({
        role: role.name,
        missingPermissions: missingRolePermissions,
      });
    }
  }

  return {
    healthy:
      missingPermissions.length === 0 &&
      duplicatePermissions.length === 0 &&
      missingRoles.length === 0 &&
      invalidMappings.length === 0,
    missingPermissions,
    duplicatePermissions,
    missingRoles,
    invalidMappings,
  };
}