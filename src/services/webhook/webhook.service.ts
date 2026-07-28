import {
  WebhookProcessResult,
  WebhookRequest,
} from "../../types/webhook";

import {
  validateWebhookEnvelope,
} from "../../validators/webhook.validator";

import {
  webhookDispatcher,
} from "./webhookDispatcher.service";

import {
  webhookPayloadService,
} from "./webhookPayload.service";

import {
  webhookResponseService,
} from "./webhookResponse.service";

export class WebhookService {
  async process(
    req: WebhookRequest
  ): Promise<WebhookProcessResult> {
    const webhook = req.webhook;

    if (!webhook) {
      throw new Error(
        "Webhook context not found."
      );
    }

    const envelope =
      validateWebhookEnvelope(
        req.body
      );

    const organizationId =
      webhookPayloadService.organizationId(
        envelope,
        webhook.organizationId
      );

    const dispatchRequest =
      webhookPayloadService.build(
        organizationId,
        envelope
      );

    const response =
      await webhookDispatcher.dispatch(
        dispatchRequest
      );

    return {
      success:
        response.success,

      processed:
        response.processed,

      requestId:
        dispatchRequest.requestId,

      source:
        dispatchRequest.source,

      event:
        dispatchRequest.event,

      data:
        response.data,

      error:
        response.success
          ? undefined
          : response.message,
    };
  }

  success(
    result: WebhookProcessResult
  ) {
    return webhookResponseService.success(
      result
    );
  }

  failure(
    requestId: string,
    error: string
  ) {
    return webhookResponseService.failure(
      requestId,
      error
    );
  }
}

export const webhookService =
  new WebhookService();