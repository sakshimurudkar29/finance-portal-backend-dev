import {
  WebhookDispatchRequest,
  WebhookDispatchResponse,
  WebhookHandler,
  WebhookSource,
} from "../../types/webhook";

import { AppError } from "../../shared/error";

import { webhookRegistry } from "./webhookRegistry.service";

class WebhookDispatcherService {
  async dispatch<T>(
    input: WebhookDispatchRequest<T>
  ): Promise<WebhookDispatchResponse> {
    const handler =
      this.resolveHandler(
        input.source,
        input.event
      );

    return handler.process(input);
  }

  private resolveHandler(
    source: WebhookSource,
    event: string
  ): WebhookHandler {
    const handler =
      webhookRegistry.resolve(source);

    if (!handler) {
      throw AppError.notFound(
        `Webhook handler not found for source ${source}.`
      );
    }

    if (!handler.supports(event as any)) {
      throw AppError.badRequest(
        `Webhook event ${event} is not supported for source ${source}.`
      );
    }

    return handler;
  }

  register(
    handler: WebhookHandler
  ) {
    webhookRegistry.register(
      handler
    );

    return this;
  }

  unregister(
    source: WebhookSource
  ) {
    webhookRegistry.unregister(
      source
    );

    return this;
  }

  handlers() {
    return webhookRegistry.handlers();
  }

  has(
    source: WebhookSource
  ) {
    return webhookRegistry.has(
      source
    );
  }

  clear() {
    webhookRegistry.clear();

    return this;
  }

  size() {
    return webhookRegistry.size();
  }
}

export const webhookDispatcher =
  new WebhookDispatcherService();