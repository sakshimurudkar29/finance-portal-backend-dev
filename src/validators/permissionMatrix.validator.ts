import { z } from "zod";

export const roleIdParamSchema =
  z.object({
    roleId:
      z.string().min(1),
  });

export const updatePermissionMatrixSchema =
  z.object({
    permissions:
      z.array(
        z.string()
      ).min(1),
  });

export const bulkPermissionSchema =
  z.object({
    roleIds:
      z.array(
        z.string()
      ).min(1),

    permissionKeys:
      z.array(
        z.string()
      ).min(1),
  });

export const cloneRoleSchema =
  z.object({
    sourceRoleId:
      z.string(),

    name:
      z.string(),

    description:
      z.string()
        .optional(),
  });

export const permissionTemplateSchema =
  z.object({
    sourceRoleId:
      z.string(),

    targetRoleId:
      z.string(),
  });