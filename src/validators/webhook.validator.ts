import { z } from "zod";
import {
  WEBHOOK_EVENTS,
  WEBHOOK_SOURCES,
} from "../types/webhook";

export const webhookHeaderSchema = z.object({
  authorization: z.string().trim().optional(),
  signature: z.string().trim().min(1),
  source: z.enum(WEBHOOK_SOURCES),
  event: z.enum(WEBHOOK_EVENTS),
  timestamp: z.string().trim().optional(),
  requestId: z.string().trim().optional(),
});

export const webhookEnvelopeSchema = z.object({
  source: z.enum(WEBHOOK_SOURCES),

  event: z.enum(WEBHOOK_EVENTS),

  payload: z.record(z.unknown()),

  metadata: z
    .object({
      organizationId: z.string().trim().optional(),
      externalId: z.string().trim().optional(),
      timestamp: z.string().trim().optional(),
      requestId: z.string().trim().optional(),
    })
    .optional(),
});

export const webhookDispatchSchema =
  webhookEnvelopeSchema.extend({
    requestId: z.string().trim(),

    organizationId: z.string().trim(),

    receivedAt: z.date(),
  });

export type WebhookHeaderInput =
  z.infer<typeof webhookHeaderSchema>;

export type WebhookEnvelopeInput =
  z.infer<typeof webhookEnvelopeSchema>;

export type WebhookDispatchInput =
  z.infer<typeof webhookDispatchSchema>;

export function validateWebhookHeaders(
  input: unknown
) {
  return webhookHeaderSchema.parse(input);
}

export function validateWebhookEnvelope(
  input: unknown
) {
  return webhookEnvelopeSchema.parse(input);
}

export function validateWebhookDispatch(
  input: unknown
) {
  return webhookDispatchSchema.parse(input);
}