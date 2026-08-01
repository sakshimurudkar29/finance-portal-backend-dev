import { randomUUID } from "crypto";

import {
  WebhookDispatchRequest,
} from "../../types/webhook";

import {
  WebhookEnvelopeInput,
} from "../../validators/webhook.validator";

export class WebhookPayloadService {
  build<T>(
    organizationId: string,
    payload: WebhookEnvelopeInput
  ): WebhookDispatchRequest<T> {
    return {
      organizationId,

      source: payload.source,

      event: payload.event,

      payload: payload.payload as T,

      requestId:
        payload.metadata?.requestId ??
        randomUUID(),

      receivedAt:
        payload.metadata?.timestamp
          ? new Date(
              payload.metadata.timestamp
            )
          : new Date(),
    };
  }

  organizationId(
    payload: WebhookEnvelopeInput,
    fallbackOrganizationId: string
  ) {
    return (
      payload.metadata?.organizationId ??
      fallbackOrganizationId
    );
  }

  requestId(
    payload: WebhookEnvelopeInput
  ) {
    return (
      payload.metadata?.requestId ??
      randomUUID()
    );
  }

  receivedAt(
    payload: WebhookEnvelopeInput
  ) {
    return payload.metadata?.timestamp
      ? new Date(
          payload.metadata.timestamp
        )
      : new Date();
  }
}

export const webhookPayloadService =
  new WebhookPayloadService();