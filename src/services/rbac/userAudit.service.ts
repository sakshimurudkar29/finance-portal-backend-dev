import {
  createAuditLog,
} from "./auditLog.service";

export async function createUserAudit(
  organizationId: string,
  userId: string,
  action: string,
  targetUserId: string,
  metadata?: Record<
    string,
    any
  >
) {
  return createAuditLog(
    organizationId,
    action,
    {
      targetUserId,
      ...metadata,
    },
    userId
  );
}