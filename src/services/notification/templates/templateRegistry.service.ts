import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";
import {
  InAppContent,
  EmailContent,
  WhatsAppContent,
  PushContent,
  RenderedNotificationContent,
  NotificationTemplateDefinition,
} from "./templateTypes";
import {
  buildStandardEmailHtml,
  buildDefaultWhatsAppText,
  buildDefaultPushContent,
} from "./templateHelpers";
import { resolveDeepLink } from "./deepLink";
import { allTemplateDefinitions } from "./definitions";

export class NotificationTemplateRegistry {
  private templates: Map<string, NotificationTemplateDefinition> = new Map();

  constructor() {
    this.registerDefaults();
  }

  private registerDefaults(): void {
    for (const def of allTemplateDefinitions) {
      this.registerTemplate(def);
    }
  }

  /**
   * Registers or overrides a template definition for an event type.
   */
  public registerTemplate(definition: NotificationTemplateDefinition): void {
    this.templates.set(definition.eventType, definition);
  }

  /**
   * Retrieves template definition for an event type.
   */
  public getTemplate(eventType: string): NotificationTemplateDefinition | undefined {
    return this.templates.get(eventType);
  }

  /**
   * Returns list of all registered event types.
   */
  public getRegisteredEventTypes(): string[] {
    return Array.from(this.templates.keys());
  }

  /**
   * Safe fallback for unknown or unregistered event types.
   */
  private renderFallbackInApp(event: NotificationEventEnvelope): InAppContent {
    return {
      title: event.payload?.title || "New notification",
      message: event.payload?.message || "A new notification is available.",
      type: (event.payload?.type as any) || "INFO",
    };
  }

  /**
   * Renders in-app notification content.
   */
  public renderInApp(event: NotificationEventEnvelope): InAppContent {
    const template = this.templates.get(event.eventType);
    if (!template) {
      return this.renderFallbackInApp(event);
    }
    try {
      return template.renderInApp(event);
    } catch {
      return this.renderFallbackInApp(event);
    }
  }

  /**
   * Renders email notification content.
   */
  public renderEmail(event: NotificationEventEnvelope, deepLink?: string | null): EmailContent {
    const resolvedLink = deepLink ?? resolveDeepLink(event.aggregateType, event.aggregateId, event.deepLink);
    const template = this.templates.get(event.eventType);

    if (template && template.renderEmail) {
      try {
        return template.renderEmail(event, resolvedLink);
      } catch {
        // Fall back to standard email renderer
      }
    }

    const inApp = this.renderInApp(event);
    return {
      subject: inApp.title,
      text: inApp.message,
      html: buildStandardEmailHtml(inApp.title, inApp.message, resolvedLink),
    };
  }

  /**
   * Renders WhatsApp notification content representation.
   */
  public renderWhatsApp(event: NotificationEventEnvelope, deepLink?: string | null): WhatsAppContent {
    const resolvedLink = deepLink ?? resolveDeepLink(event.aggregateType, event.aggregateId, event.deepLink);
    const template = this.templates.get(event.eventType);

    if (template && template.renderWhatsApp) {
      try {
        return template.renderWhatsApp(event, resolvedLink);
      } catch {
        // Fall back to standard WhatsApp text
      }
    }

    const inApp = this.renderInApp(event);
    return {
      text: buildDefaultWhatsAppText(inApp.title, inApp.message, resolvedLink),
    };
  }

  /**
   * Renders push notification content representation.
   */
  public renderPush(event: NotificationEventEnvelope, deepLink?: string | null): PushContent {
    const resolvedLink = deepLink ?? resolveDeepLink(event.aggregateType, event.aggregateId, event.deepLink);
    const template = this.templates.get(event.eventType);

    if (template && template.renderPush) {
      try {
        return template.renderPush(event, resolvedLink);
      } catch {
        // Fall back to standard push content
      }
    }

    const inApp = this.renderInApp(event);
    return buildDefaultPushContent(inApp.title, inApp.message, resolvedLink);
  }

  /**
   * Renders all channel representations simultaneously.
   */
  public renderAll(event: NotificationEventEnvelope): RenderedNotificationContent {
    const deepLink = resolveDeepLink(event.aggregateType, event.aggregateId, event.deepLink);
    const inApp = this.renderInApp(event);
    const email = this.renderEmail(event, deepLink);
    const whatsapp = this.renderWhatsApp(event, deepLink);
    const push = this.renderPush(event, deepLink);

    return {
      inApp,
      email,
      whatsapp,
      push,
      deepLink,
    };
  }
}

// Global Singleton Instance
export const templateRegistry = new NotificationTemplateRegistry();

/**
 * Drop-in replacement for orchestrator formatNotificationContent.
 */
export function formatNotificationContent(event: NotificationEventEnvelope): InAppContent {
  return templateRegistry.renderInApp(event);
}

/**
 * Helper to render email content from a persisted Notification entity for the delivery worker.
 */
export function renderEmailForNotification(notification: {
  title?: string | null;
  message?: string | null;
  deepLink?: string | null;
}): {
  subject: string;
  html: string;
  text: string;
} {
  const title = notification?.title || "New Notification";
  const message = notification?.message || "";
  const deepLink = notification?.deepLink;

  return {
    subject: title,
    text: message,
    html: buildStandardEmailHtml(title, message, deepLink),
  };
}
