import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

export async function createRole(
  name: string,
  description?: string
) {
  const existingRole =
    await prisma.role.findUnique({
      where: {
        name,
      },
    });

  if (existingRole) {
    throw AppError.conflict(
      "Role already exists."
    );
  }

  return prisma.role.create({
    data: {
      name,
      description,
    },
  });
}

export async function updateRole(
  roleId: string,
  payload: {
    name?: string;
    description?: string;
  }
) {
  const role =
    await prisma.role.findUnique({
      where: {
        id: roleId,
      },
    });

  if (!role) {
    throw AppError.notFound(
      "Role not found."
    );
  }

  return prisma.role.update({
    where: {
      id: roleId,
    },
    data: payload,
  });
}

export async function deleteRole(
  roleId: string
) {
  const role =
    await prisma.role.findUnique({
      where: {
        id: roleId,
      },
      include: {
        users: true,
      },
    });

  if (!role) {
    throw AppError.notFound(
      "Role not found."
    );
  }

  if (
    role.users.length > 0
  ) {
    throw AppError.badRequest(
      "Role is assigned to users."
    );
  }

  await prisma.rolePermission.deleteMany(
    {
      where: {
        roleId,
      },
    }
  );

  return prisma.role.delete({
    where: {
      id: roleId,
    },
  });
}

export async function getRoles() {
  return prisma.role.findMany({
    include: {
      rolePermissions: {
        include: {
          permission: true,
        },
      },
    },
    orderBy: {
      name: "asc",
    },
  });
}

export async function getRoleById(
  roleId: string
) {
  const role =
    await prisma.role.findUnique({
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
    throw AppError.notFound(
      "Role not found."
    );
  }

  return role;
}

export async function assignPermissions(
  roleId: string,
  permissions: string[]
) {
  const role =
    await prisma.role.findUnique({
      where: {
        id: roleId,
      },
    });

  if (!role) {
    throw AppError.notFound(
      "Role not found."
    );
  }

  const permissionRecords =
    await prisma.permission.findMany(
      {
        where: {
          key: {
            in: permissions,
          },
        },
      }
    );

  await prisma.rolePermission.createMany(
    {
      data:
        permissionRecords.map(
          (
            permission
          ) => ({
            roleId,
            permissionId:
              permission.id,
          })
        ),
      skipDuplicates: true,
    }
  );

  return getRoleById(
    roleId
  );
}

export async function removePermissions(
  roleId: string,
  permissions: string[]
) {
  const permissionRecords =
    await prisma.permission.findMany(
      {
        where: {
          key: {
            in: permissions,
          },
        },
      }
    );

  await prisma.rolePermission.deleteMany(
    {
      where: {
        roleId,
        permissionId: {
          in:
            permissionRecords.map(
              (
                permission
              ) =>
                permission.id
            ),
        },
      },
    }
  );

  return getRoleById(
    roleId
  );
}

export async function getRolePermissions(
  roleId: string
) {
  const role =
    await prisma.role.findUnique({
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
    throw AppError.notFound(
      "Role not found."
    );
  }

  return role.rolePermissions.map(
    (
      item
    ) =>
      item.permission
  );
}