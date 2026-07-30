import {
  RegisteredWebhook,
  WebhookHandler,
  WebhookRegistry,
  WebhookSource,
} from "../../types/webhook";

class WebhookRegistryService
  implements WebhookRegistry
{
  private readonly registry =
    new Map<
      WebhookSource,
      WebhookHandler
    >();

  register(
    handler: WebhookHandler
  ): void {
    this.registry.set(
      handler.source,
      handler
    );
  }

  resolve(
    source: WebhookSource
  ): WebhookHandler | undefined {
    return this.registry.get(source);
  }

  handlers(): RegisteredWebhook[] {
    return Array.from(
      this.registry.entries()
    ).map(
      ([source, handler]) => ({
        source,
        handler,
      })
    );
  }

  has(
    source: WebhookSource
  ): boolean {
    return this.registry.has(
      source
    );
  }

  unregister(
    source: WebhookSource
  ): boolean {
    return this.registry.delete(
      source
    );
  }

  clear(): void {
    this.registry.clear();
  }

  size(): number {
    return this.registry.size;
  }
}

export const webhookRegistry =
  new WebhookRegistryService();