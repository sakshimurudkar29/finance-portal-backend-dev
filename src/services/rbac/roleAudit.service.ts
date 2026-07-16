import {
  createAuditLog,
} from "./auditLog.service";

export async function createRoleAudit(
  organizationId: string,
  userId: string,
  action: string,
  roleId: string,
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
      ...metadata,
    },
    userId
  );
}