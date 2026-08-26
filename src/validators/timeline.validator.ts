import { z } from "zod";

export const CreateTimelineEventSchema = z.object({
  customerId: z.string().cuid(),
  sourceEventId: z.string().trim().min(1).optional(),
  idempotencyKey: z.string().trim().min(1).optional(),
  eventType: z.string().min(1),
  source: z.string().min(1),
  channel: z.string().optional(),
  confidence: z.number().min(0).max(1).optional(),
  payloadVersion: z.string().default("1.0"),
  metadata: z.any().optional(),
  externalId: z.string().optional(),
  provenance: z.record(z.any()).optional(),
  relatedEntityIds: z.array(z.string()).default([]),
  actorId: z.string().optional(),

  actorName: z.string().optional(),
  timestamp: z.string().datetime().optional().transform((val) => (val ? new Date(val) : new Date())),
});

export type CreateTimelineEventDTO = z.infer<typeof CreateTimelineEventSchema>;
