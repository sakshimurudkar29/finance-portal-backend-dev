import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { PrismaTransactionClient } from "../lib/prisma";
import { DuplicateLeadSignalError, persistLeadSignal } from "./leadSignal.service";

export const LEAD_SIGNAL_CREATED_EVENT = "lead.signal.created";

type Transaction = PrismaTransactionClient;

export interface PublishActivitySignalInput {
  organizationId: string;
  leadId: string;
  sourceId: string;
  occurredAt: Date;
  payload: Record<string, unknown>;
}

export function leadSignalIdempotencyKey(input: Pick<PublishActivitySignalInput, "organizationId" | "leadId" | "sourceId" | "occurredAt">): string {
  return createHash("sha256")
    .update([input.organizationId, input.leadId, LEAD_SIGNAL_CREATED_EVENT, input.occurredAt.toISOString(), input.sourceId].join(":"))
    .digest("hex");
}

/**
 * Writes the canonical signal and its outbox record in the activity transaction.
 * A rolled-back activity therefore never becomes a worker event.
 */
export async function publishActivitySignal(tx: Transaction, input: PublishActivitySignalInput): Promise<void> {
  const idempotencyKey = leadSignalIdempotencyKey(input);
  let signalId: string;
  try {
    const signal = await persistLeadSignal({
      organizationId: input.organizationId,
      leadId: input.leadId,
      source: "ACTIVITY",
      eventType: "ACTIVITY.CREATED",
      occurredAt: input.occurredAt,
      idempotencyKey,
      payload: { ...input.payload, sourceId: input.sourceId },
    }, tx);
    signalId = signal.id;
  } catch (error) {
    if (error instanceof DuplicateLeadSignalError) {
      const existing = await tx.leadSignal.findUnique({ where: { idempotencyKey }, select: { id: true } });
      if (existing) signalId = existing.id;
      else throw error;
    } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await tx.leadSignal.findUnique({ where: { idempotencyKey }, select: { id: true } });
      if (existing) signalId = existing.id;
      else throw error;
    } else {
      throw error;
    }
  }
  // Upsert repairs an interrupted prior publish without creating a second event.
  await tx.leadSignalEvent.upsert({
    where: { signalId_eventType: { signalId, eventType: LEAD_SIGNAL_CREATED_EVENT } },
    update: {},
    create: { signalId, eventType: LEAD_SIGNAL_CREATED_EVENT, idempotencyKey },
  });
}
