import { Prisma } from "@prisma/client";

export const CUSTOMER_EVENT_PRODUCERS = ["activity", "deal", "task", "invoice", "payment", "email", "whatsapp", "call", "meeting", "campaign", "support", "product", "lifecycle"] as const;
export type CustomerEventProducer = (typeof CUSTOMER_EVENT_PRODUCERS)[number];

export const CUSTOMER_TIMELINE_EVENT_REGISTRY = [
  { producer: "email", eventType: "EMAIL.SENT", description: "Email sent to customer" },
  { producer: "email", eventType: "EMAIL.RECEIVED", description: "Email received from customer" },
  { producer: "email", eventType: "EMAIL.OPENED", description: "Email opened by customer" },
  { producer: "email", eventType: "EMAIL.CLICKED", description: "Link clicked in email" },
  { producer: "email", eventType: "EMAIL.BOUNCED", description: "Email delivery failed" },
  { producer: "whatsapp", eventType: "WHATSAPP.SENT", description: "WhatsApp sent to customer" },
  { producer: "whatsapp", eventType: "WHATSAPP.RECEIVED", description: "WhatsApp received from customer" },
  { producer: "call", eventType: "CALL.INITIATED", description: "Call initiated" },
  { producer: "call", eventType: "CALL.COMPLETED", description: "Call completed" },
  { producer: "call", eventType: "CALL.MISSED", description: "Call missed" },
  { producer: "meeting", eventType: "MEETING.SCHEDULED", description: "Meeting scheduled" },
  { producer: "meeting", eventType: "MEETING.COMPLETED", description: "Meeting completed" },
  { producer: "meeting", eventType: "MEETING.CANCELLED", description: "Meeting cancelled" },
  { producer: "campaign", eventType: "CAMPAIGN.CREATED", description: "Campaign created" },
  { producer: "campaign", eventType: "CAMPAIGN.SENT", description: "Campaign sent" },
  { producer: "campaign", eventType: "CAMPAIGN.CLICKED", description: "Campaign link clicked" },
  { producer: "support", eventType: "SUPPORT.TICKET_CREATED", description: "Support ticket created" },
  { producer: "support", eventType: "SUPPORT.TICKET_UPDATED", description: "Support ticket updated" },
  { producer: "support", eventType: "SUPPORT.TICKET_CLOSED", description: "Support ticket closed" },
  { producer: "product", eventType: "PRODUCT.FEATURE_ADOPTED", description: "Feature adopted by customer" },
  { producer: "product", eventType: "PRODUCT.USAGE_MILESTONE", description: "Customer reached usage milestone" },
  { producer: "lifecycle", eventType: "LIFECYCLE.STAGE_CHANGED", description: "Customer lifecycle stage changed" },
] as const;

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
