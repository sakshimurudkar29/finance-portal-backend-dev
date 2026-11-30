import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { scrubSensitiveMetadata } from "../../shared/utils/metadataScrubber";

export type LedgerAuditAction =
  | "ACCOUNT_CREATED"
  | "ACCOUNT_UPDATED"
  | "ACCOUNT_STATUS_CHANGED"
  | "FISCAL_YEAR_CREATED"
  | "PERIOD_GENERATED"
  | "PERIOD_CLOSED"
  | "PERIOD_REOPENED"
  | "LEDGER_SETTINGS_UPDATED";

export interface LedgerAuditInput {
  organizationId: string;
  actorId?: string | null;
  action: LedgerAuditAction;
  entityType: "Account" | "FiscalYear" | "AccountingPeriod" | "GeneralLedgerSetting";
  entityId: string;
  metadata?: Record<string, any>;
  tx?: Prisma.TransactionClient;
}

export async function recordLedgerAudit(input: LedgerAuditInput): Promise<any> {
  const client = input.tx || prisma;

  if (!client || typeof (client as any).auditLog?.create !== "function") {
    return null;
  }

  const rawMetadata = input.metadata || {};
  const scrubbed = scrubSensitiveMetadata(rawMetadata);

  const payload: Record<string, any> = {
    ...scrubbed,
    entityType: input.entityType,
    entityId: input.entityId,
  };

  try {
    const log = await (client as any).auditLog.create({
      data: {
        organizationId: input.organizationId,
        userId: input.actorId || null,
        action: input.action,
        metadata: payload,
      },
    });
    return log;
  } catch (err) {
    console.error("Failed to record ledger audit log:", err);
    throw err;
  }
}
