import { z } from "zod";

export const roleIdParamSchema = z.object({
  roleId: z.string().min(1),
});

export const permissionKeyParamSchema = z.object({
  permission: z.string().min(1),
});

export const assignPermissionsSchema = z.object({
  roleId: z.string().min(1),
  permissions: z.array(
    z.string().min(1)
  ).min(1),
});

export const removePermissionsSchema =
  z.object({
    roleId: z.string().min(1),
    permissions: z.array(
      z.string().min(1)
    ).min(1),
  });

export const updateRoleSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().optional(),
});

export const createRoleSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().optional(),
});

export const userPermissionQuerySchema =
  z.object({
    userId: z.string().min(1),
  });

export const rolePermissionQuerySchema =
  z.object({
    roleId: z.string().min(1),
  });

export const permissionModuleQuerySchema =
  z.object({
    module: z.string().optional(),
  });