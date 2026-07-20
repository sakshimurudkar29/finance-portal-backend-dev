import { z } from "zod";

export const assignUserRoleSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    organizationId: z.string().uuid(),
    roleId: z.string().uuid(),
  }),
});

export const changeUserRoleSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    organizationId: z.string().uuid(),
    roleId: z.string().uuid(),
  }),
});

export const removeUserRoleSchema = z.object({
  body: z.object({
    userId: z.string().uuid(),
    organizationId: z.string().uuid(),
  }),
});

export const getUserRolesSchema = z.object({
  params: z.object({
    userId: z.string().uuid(),
  }),
});

export type AssignUserRoleInput = z.infer<typeof assignUserRoleSchema>;
export type ChangeUserRoleInput = z.infer<typeof changeUserRoleSchema>;
export type RemoveUserRoleInput = z.infer<typeof removeUserRoleSchema>;
export type GetUserRolesInput = z.infer<typeof getUserRolesSchema>;