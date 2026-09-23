import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";

export type VisualNotificationType = "INFO" | "SUCCESS" | "WARNING" | "ERROR";

export interface InAppContent {
  title: string;
  message: string;
  type: VisualNotificationType;
}

export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

export interface WhatsAppContent {
  text: string;
}

export interface PushContent {
  title: string;
  body: string;
  deepLink?: string;
}

export interface RenderedNotificationContent {
  inApp: InAppContent;
  email: EmailContent;
  whatsapp: WhatsAppContent;
  push: PushContent;
  deepLink?: string | null;
}

export interface NotificationTemplateDefinition {
  eventType: string;
  renderInApp: (event: NotificationEventEnvelope) => InAppContent;
  renderEmail?: (event: NotificationEventEnvelope, deepLink?: string | null) => EmailContent;
  renderWhatsApp?: (event: NotificationEventEnvelope, deepLink?: string | null) => WhatsAppContent;
  renderPush?: (event: NotificationEventEnvelope, deepLink?: string | null) => PushContent;
}
