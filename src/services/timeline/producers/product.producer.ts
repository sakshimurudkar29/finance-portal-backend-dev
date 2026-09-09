import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../../lib/prisma";
import { CustomerTimelineEventInput } from "../../../contracts/customerTimelineEvent.contract";
import { emitCustomerTimelineEvent } from "../../customerTimelineProducer.service";

export class ProductTimelineProducer {
  constructor(private db: PrismaClient = defaultPrisma) {}

  async emitProductEvent(input: Omit<CustomerTimelineEventInput, 'producer' | 'source'>) {
    await emitCustomerTimelineEvent({
      ...input,
      producer: "product",
      source: "INTEGRATION_ENGINE",
    });
  }
}

export const productTimelineProducer = new ProductTimelineProducer();
