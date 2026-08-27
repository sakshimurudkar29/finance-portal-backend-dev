import { Prisma } from "@prisma/client";
import { prisma, ExtendedPrismaClient, PrismaTransactionClient } from "../lib/prisma";
import { CanonicalLeadSignal, LEAD_SIGNAL_EVENT_TYPES } from "../contracts/leadSignal.contract";

export class DuplicateLeadSignalError extends Error {
  constructor(public readonly idempotencyKey: string) {
    super(`Lead signal with idempotency key ${idempotencyKey} has already been processed.`);
    this.name = "DuplicateLeadSignalError";
  }
}

function validateSignal(signal: CanonicalLeadSignal): void {
  if (!signal.organizationId || !signal.leadId || !signal.eventType || !signal.idempotencyKey) {
    throw new Error("organizationId, leadId, eventType, and idempotencyKey are required.");
  }
  if (Number.isNaN(signal.occurredAt.getTime())) throw new Error("occurredAt must be a valid date.");
  const [eventSource, eventName] = signal.eventType.split(".");
  if (eventSource !== signal.source || !LEAD_SIGNAL_EVENT_TYPES[signal.source].includes(eventName as never)) {
    throw new Error("eventType must be a supported source-qualified event.");
  }
}

export async function persistLeadSignal(
  signal: CanonicalLeadSignal,
  client: ExtendedPrismaClient | PrismaTransactionClient = prisma
) {
  validateSignal(signal);

  const existing = await client.leadSignal.findUnique({
    where: { idempotencyKey: signal.idempotencyKey },
    select: { id: true },
  });
  if (existing) throw new DuplicateLeadSignalError(signal.idempotencyKey);

  const lead = await client.lead.findFirst({
    where: { id: signal.leadId, organizationId: signal.organizationId },
    select: { id: true },
  });
  if (!lead) throw new Error("Lead does not belong to the supplied organization.");

  try {
    return await client.leadSignal.create({
      data: {
        ...signal,
        payload: signal.payload as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new DuplicateLeadSignalError(signal.idempotencyKey);
    }
    throw error;
  }
}
