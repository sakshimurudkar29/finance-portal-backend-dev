import { prisma } from "../lib/prisma";
import { Prisma } from "@prisma/client";

export interface AuditRecordInput {
  organizationId: string;
  actorId?: string | null;
  userId?: string | null;
  action: string;
  entity?: string;
  entityType?: string;
  entityId?: string;
  details?: Record<string, any>;
  metadata?: Record<string, any>;
}

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /token/i,
  /secret/i,
  /authorization/i,
  /signedurl/i,
  /credential/i,
  /apikey/i,
  /cookie/i,
  /privatekey/i,
  /bearer/i,
  /creditcard/i,
  /cvv/i,
];

/**
 * Recursively scrub sensitive keys and values from audit metadata.
 */
export function scrubAuditMetadata(data: any): any {
  if (data === null || data === undefined) {
    return data;
  }

  if (typeof data !== "object") {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => scrubAuditMetadata(item));
  }

  const scrubbed: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    const isSensitive = SENSITIVE_KEY_PATTERNS.some((pattern) => pattern.test(key));
    if (isSensitive) {
      scrubbed[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      scrubbed[key] = scrubAuditMetadata(value);
    } else {
      scrubbed[key] = value;
    }
  }

  return scrubbed;
}

export class AuditEventService {
  /**
   * Record an immutable audit log entry in the database.
   * Automatically scrubs sensitive information from metadata.
   */
  public static async record(
    input: AuditRecordInput,
    tx?: Prisma.TransactionClient
  ) {
    if (!input.organizationId) {
      return null;
    }

    const client = tx || prisma;
    const actorId = input.actorId ?? input.userId ?? null;
    const entityType = input.entityType ?? input.entity;
    const rawDetails = input.metadata ?? input.details ?? {};

    const metadataPayload: Record<string, any> = {
      ...scrubAuditMetadata(rawDetails),
    };

    if (entityType) {
      metadataPayload.entityType = entityType;
    }
    if (input.entityId) {
      metadataPayload.entityId = input.entityId;
    }

    if (!client || !client.auditLog) {
      return null;
    }

    try {
      const log = await client.auditLog.create({
        data: {
          organizationId: input.organizationId,
          userId: actorId,
          action: input.action,
          metadata: metadataPayload,
        },
      });
      return log;
    } catch (err) {
      console.error("Failed to record audit log:", err);
      return null;
    }
  }
}

