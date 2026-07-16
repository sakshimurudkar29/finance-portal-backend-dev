import { z } from "zod";

export const createRoleSchema =
  z.object({
    name: z
      .string()
      .min(2)
      .max(100),

    description: z
      .string()
      .max(255)
      .optional(),
  });

export const updateRoleSchema =
  z.object({
    name: z
      .string()
      .min(2)
      .max(100)
      .optional(),

    description: z
      .string()
      .max(255)
      .optional(),
  });

export const roleIdParamSchema =
  z.object({
    roleId: z.string(),
  });

export const assignPermissionSchema =
  z.object({
    permissions:
      z.array(
        z.string()
      )
      .min(1),
  });

export const removePermissionSchema =
  z.object({
    permissions:
      z.array(
        z.string()
      )
      .min(1),
  });

export type CreateRoleInput =
  z.infer<
    typeof createRoleSchema
  >;

export type UpdateRoleInput =
  z.infer<
    typeof updateRoleSchema
  >;

export type AssignPermissionInput =
  z.infer<
    typeof assignPermissionSchema
  >;