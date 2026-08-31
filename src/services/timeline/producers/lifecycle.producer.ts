import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../../lib/prisma";
import { CustomerTimelineEventInput } from "../../../contracts/customerTimelineEvent.contract";
import { emitCustomerTimelineEvent } from "../../customerTimelineProducer.service";

export class LifecycleTimelineProducer {
  constructor(private db: PrismaClient = defaultPrisma) {}

  async emitStageChange(
    organizationId: string,
    customerId: string,
    oldState: string,
    newState: string,
    occurredAt: Date
  ) {
    // Ensure idempotency key remains stable if the same state transition is processed, 
    // but allows legitimate state changes. 
    // We use a date rounded to the nearest minute or simply use the transition intent.
    // Given the requirement, using the state transition itself is safer for uniqueness.
    const input: CustomerTimelineEventInput = {
      organizationId,
      producer: "lifecycle",
      entityId: customerId,
      sourceEventId: `lifecycle:${customerId}:${oldState}:${newState}:${occurredAt.toISOString().slice(0, 16)}`,
      eventType: "LIFECYCLE.STAGE_CHANGED",
      source: "INTERNAL",
      occurredAt,
      metadata: { oldState, newState },
    };

    try {
      await emitCustomerTimelineEvent(input);
    } catch (error) {
      console.error(`Failed to emit lifecycle event for customer ${customerId}:`, error);
    }
  }
}

export const lifecycleTimelineProducer = new LifecycleTimelineProducer();
