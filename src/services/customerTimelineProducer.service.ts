import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { CustomerTimelineEventInput } from "../contracts/customerTimelineEvent.contract";
import { resolveCustomerId } from "./customerTimelineIdentity.service";

export async function emitCustomerTimelineEvent(input: CustomerTimelineEventInput) {
  const idempotencyKey = `${input.producer}:${input.sourceEventId}:${input.eventType}`;
  const idempotencyWhere = {
    organizationId_idempotencyKey: {
      organizationId: input.organizationId,
      idempotencyKey,
    },
  };
  const existing = await prisma.customerTimelineEvent.findUnique({ where: idempotencyWhere });
  if (existing) return existing;

  const customerId = await resolveCustomerId(input.producer, input.entityId, input.organizationId);
  try {
    return await prisma.customerTimelineEvent.create({
      data: {
        organizationId: input.organizationId,
        customerId,
        sourceEventId: input.sourceEventId,
        idempotencyKey,
        eventType: input.eventType,
        source: input.source,
        channel: input.channel,
        confidence: input.confidence,
        payloadVersion: input.payloadVersion ?? "1.0",
        metadata: input.metadata,
        externalId: input.externalId,
        provenance: input.provenance,
        relatedEntityIds: input.relatedEntityIds ?? [],
        actorId: input.actorId,
        actorName: input.actorName,
        timestamp: input.occurredAt ?? new Date(),
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return prisma.customerTimelineEvent.findUniqueOrThrow({ where: idempotencyWhere });
    }
    throw error;
  }
}
