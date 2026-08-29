import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../../lib/prisma";
import { CustomerTimelineEventInput } from "../../../contracts/customerTimelineEvent.contract";
import { emitCustomerTimelineEvent } from "../../customerTimelineProducer.service";

export class SupportTimelineProducer {
  constructor(private db: PrismaClient = defaultPrisma) {}

  async emitSupportEvent(input: Omit<CustomerTimelineEventInput, 'producer' | 'source'>) {
    await emitCustomerTimelineEvent({
      ...input,
      producer: "support",
      source: "INTEGRATION_ENGINE",
    });
  }
}

export const supportTimelineProducer = new SupportTimelineProducer();
