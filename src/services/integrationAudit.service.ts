import { prisma } from "../lib/prisma";
import { sanitizeSecretText } from "./syncRun.service";

export type IntegrationAuditAction =
  | "INTEGRATION_CREATED"
  | "INTEGRATION_UPDATED"
  | "INTEGRATION_DELETED"
  | "INTEGRATION_CONNECTED"
  | "INTEGRATION_RECONNECTED"
  | "INTEGRATION_PAUSED"
  | "INTEGRATION_RESUMED"
  | "INTEGRATION_CREDENTIALS_ROTATED"
  | "INTEGRATION_SYNC_TRIGGERED"
  | "INTEGRATION_SYNC_CANCELLED"
  | "INTEGRATION_SYNC_ERROR_RETRIED";

/**
 * Deeply sanitize an object, removing any credentials or secrets.
 */
function sanitizeAuditMetadata(obj: any): any {
  if (!obj) return obj;
  if (typeof obj === "string") {
    return sanitizeSecretText(obj);
  }
  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeAuditMetadata(item));
  }
  if (typeof obj === "object") {
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(obj)) {
      const lowerKey = key.toLowerCase();
      // Completely redact secret keys
      if (
        lowerKey.includes("key") ||
        lowerKey.includes("token") ||
        lowerKey.includes("secret") ||
        lowerKey.includes("password") ||
        lowerKey.includes("auth") ||
        lowerKey.includes("credential")
      ) {
        result[key] = "[REDACTED]";
      } else {
        result[key] = sanitizeAuditMetadata(value);
      }
    }
    return result;
  }
  return obj;
}

/**
 * Record an audit log for integration configuration and lifecycle changes.
 */
export async function recordIntegrationAuditEvent(
  organizationId: string,
  action: IntegrationAuditAction | string,
  metadata?: Record<string, any>,
  userId?: string
): Promise<any> {
  try {
    const sanitizedMeta = metadata ? sanitizeAuditMetadata(metadata) : undefined;
    return await prisma.auditLog.create({
      data: {
        organizationId,
        userId: userId || null,
        action,
        metadata: sanitizedMeta,
      },
    });
  } catch (error) {
    // Audit logging is best effort and should not fail primary operations
    console.error("Failed to write integration audit log:", error);
    return null;
  }
}

