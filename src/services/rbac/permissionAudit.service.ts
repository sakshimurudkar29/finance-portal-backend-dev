import {
  createAuditLog,
} from "./auditLog.service";

export async function createPermissionAudit(
  organizationId: string,
  userId: string,
  action: string,
  roleId: string,
  permissions: string[],
  metadata?: Record<
    string,
    any
  >
) {
  return createAuditLog(
    organizationId,
    action,
    {
      roleId,
      permissions,
      ...metadata,
    },
    userId
  );
}