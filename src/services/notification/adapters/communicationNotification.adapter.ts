import crypto from "crypto";
import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";
import { ingestNotificationEvent, IngestionResponse } from "../eventIngestion.service";
import { logger } from "../../../shared/logger";

export interface WhatsAppReceivedInput {
  organizationId: string;
  messageId: string;
  conversationId: string;
  messagePreview: string;
  senderPhone: string;
  senderName?: string;
  assignedToId?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface EmailReceivedInput {
  organizationId: string;
  emailId: string;
  subject: string;
  fromAddress: string;
  senderName?: string;
  recipientEmail?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface CallMissedInput {
  organizationId: string;
  callId: string;
  contactId: string;
  callerName?: string;
  callerPhone?: string;
  duration?: number;
  actorId?: string;
  timestamp?: Date;
}

export class CommunicationNotificationAdapter {
  /**
   * Adapts an incoming WhatsApp message into a notification event.
   */
  public static async notifyWhatsAppReceived(
    input: WhatsAppReceivedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      messageId,
      conversationId,
      messagePreview,
      senderPhone,
      senderName,
      assignedToId,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "COMMUNICATION.WHATSAPP_RECEIVED",
      aggregateType: "COMMUNICATION",
      aggregateId: messageId,
      idempotencyKey: `${organizationId}:whatsapp_received:${messageId}`,
      actor: actorId ? { id: actorId, name: senderName } : undefined,
      payload: {
        messageId,
        conversationId,
        messagePreview,
        senderPhone,
        senderName: senderName || senderPhone,
        assignedToId,
        title: `WhatsApp message from ${senderName || senderPhone}`,
        message: messagePreview || "New WhatsApp message received",
      },
      priority: "normal",
      deepLink: `/inbox/conversations/${conversationId}`,
      targetRecipients: assignedToId ? { userIds: [assignedToId] } : undefined,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, messageId, organizationId }, "Failed to ingest WhatsApp notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts an incoming email into a notification event.
   */
  public static async notifyEmailReceived(
    input: EmailReceivedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      emailId,
      subject,
      fromAddress,
      senderName,
      recipientEmail,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "COMMUNICATION.EMAIL_RECEIVED",
      aggregateType: "COMMUNICATION",
      aggregateId: emailId,
      idempotencyKey: `${organizationId}:email_received:${emailId}`,
      actor: actorId ? { id: actorId, name: senderName, email: fromAddress } : undefined,
      payload: {
        emailId,
        subject,
        fromAddress,
        senderName: senderName || fromAddress,
        recipientEmail,
        subjectPreview: subject,
        messagePreview: subject,
        title: `New email from ${senderName || fromAddress}`,
        message: subject || "New email received",
      },
      priority: "normal",
      deepLink: `/communications/emails/${emailId}`,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, emailId, organizationId }, "Failed to ingest Email notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts a missed call into a notification event.
   */
  public static async notifyCallMissed(
    input: CallMissedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      callId,
      contactId,
      callerName,
      callerPhone,
      duration,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "COMMUNICATION.CALL_MISSED",
      aggregateType: "COMMUNICATION",
      aggregateId: callId,
      idempotencyKey: `${organizationId}:call_missed:${callId}`,
      actor: actorId ? { id: actorId, name: callerName } : undefined,
      payload: {
        callId,
        contactId,
        callerName: callerName || callerPhone || "Unknown Caller",
        callerPhone,
        duration: duration ?? 0,
        title: "Missed call",
        message: `Missed call from ${callerName || callerPhone || "Someone"}`,
      },
      priority: "normal",
      deepLink: `/calls/${callId}`,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, callId, organizationId }, "Failed to ingest Missed Call notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }
}
