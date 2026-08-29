import { PrismaClient } from "@prisma/client";
import { prisma as defaultPrisma } from "../../../lib/prisma";
import { CustomerTimelineEventInput } from "../../../contracts/customerTimelineEvent.contract";
import { emitCustomerTimelineEvent } from "../../customerTimelineProducer.service";

export class CampaignTimelineProducer {
  constructor(private db: PrismaClient = defaultPrisma) {}

  async emitCampaignEvent(input: Omit<CustomerTimelineEventInput, 'producer' | 'source'>) {
    await emitCustomerTimelineEvent({
      ...input,
      producer: "campaign",
      source: "INTEGRATION_ENGINE",
    });
  }
}

export const campaignTimelineProducer = new CampaignTimelineProducer();
