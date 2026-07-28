import { randomUUID } from "crypto";

import {
  WebhookContext,
  WebhookEvent,
  WebhookSource,
} from "../../types/webhook";

export class WebhookEventService {
  create(
    organizationId: string,
    source: WebhookSource,
    event: WebhookEvent,
    signature: string,
    requestId?: string,
    receivedAt?: Date
  ): WebhookContext {
    return {
      requestId:
        requestId ??
        randomUUID(),

      organizationId,

      source,

      event,

      signature,

      receivedAt:
        receivedAt ??
        new Date(),
    };
  }

  clone(
    context: WebhookContext
  ): WebhookContext {
    return {
      requestId:
        context.requestId,

      organizationId:
        context.organizationId,

      source:
        context.source,

      event:
        context.event,

      signature:
        context.signature,

      receivedAt:
        context.receivedAt,
    };
  }

  updateOrganization(
    context: WebhookContext,
    organizationId: string
  ): WebhookContext {
    return {
      ...context,
      organizationId,
    };
  }

  updateRequestId(
    context: WebhookContext,
    requestId: string
  ): WebhookContext {
    return {
      ...context,
      requestId,
    };
  }

  updateReceivedAt(
    context: WebhookContext,
    receivedAt: Date
  ): WebhookContext {
    return {
      ...context,
      receivedAt,
    };
  }

  updateSignature(
    context: WebhookContext,
    signature: string
  ): WebhookContext {
    return {
      ...context,
      signature,
    };
  }
}

export const webhookEventService =
  new WebhookEventService();