import { Prisma } from "@prisma/client";

export const CUSTOMER_EVENT_PRODUCERS = ["activity", "deal", "task", "invoice", "payment", "email", "whatsapp", "call", "meeting"] as const;
export type CustomerEventProducer = (typeof CUSTOMER_EVENT_PRODUCERS)[number];

export interface CustomerTimelineEventInput {
  organizationId: string;
  producer: CustomerEventProducer;
  entityId: string;
  sourceEventId: string;
  eventType: string;
  source: string;
  occurredAt?: Date;
  channel?: string;
  confidence?: number;
  payloadVersion?: string;
  metadata?: Prisma.InputJsonValue;
  externalId?: string;
  provenance?: Prisma.InputJsonValue;
  relatedEntityIds?: string[];
  actorId?: string;
  actorName?: string;
}