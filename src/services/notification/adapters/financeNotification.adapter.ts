import crypto from "crypto";
import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";
import { ingestNotificationEvent, IngestionResponse } from "../eventIngestion.service";
import { logger } from "../../../shared/logger";

export interface PaymentReceivedInput {
  organizationId: string;
  paymentId: string;
  invoiceId: string;
  amount: number;
  currency: string;
  invoiceNumber?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface PaymentFailedInput {
  organizationId: string;
  paymentId: string;
  invoiceId?: string;
  amount: number;
  currency?: string;
  invoiceNumber?: string;
  failureReason?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface InvoiceCreatedInput {
  organizationId: string;
  invoiceId: string;
  invoiceNumber?: string;
  amount: number;
  clientName?: string;
  dueDate?: string | Date;
  createdById?: string;
  actorId?: string;
  timestamp?: Date;
}

export interface InvoiceOverdueInput {
  organizationId: string;
  invoiceId: string;
  invoiceNumber?: string;
  amount?: number;
  clientName?: string;
  dueDate?: string | Date;
  createdById?: string;
  actorId?: string;
  timestamp?: Date;
}

export class FinanceNotificationAdapter {
  /**
   * Adapts a successful payment verification or webhook event.
   * Uses deterministic idempotency key ${organizationId}:payment_received:${paymentId}
   * so both verify and webhook share deduplication.
   */
  public static async notifyPaymentReceived(
    input: PaymentReceivedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      paymentId,
      invoiceId,
      amount,
      currency,
      invoiceNumber,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "PAYMENT.RECEIVED",
      aggregateType: "PAYMENT",
      aggregateId: paymentId,
      idempotencyKey: `${organizationId}:payment_received:${paymentId}`,
      actor: actorId ? { id: actorId } : undefined,
      payload: {
        paymentId,
        invoiceId,
        amount,
        currency,
        invoiceNumber,
        title: "Payment received",
        message: `Payment of ${amount} ${currency} received${invoiceNumber ? ` for invoice #${invoiceNumber}` : ""}`,
      },
      priority: "normal",
      deepLink: `/finance/payments/${paymentId}`,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, paymentId, organizationId }, "Failed to ingest Payment Received notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts a failed payment webhook event.
   * Emits PAYMENT.FAILED with priority 'critical'.
   */
  public static async notifyPaymentFailed(
    input: PaymentFailedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      paymentId,
      invoiceId,
      amount,
      currency,
      invoiceNumber,
      failureReason,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "PAYMENT.FAILED",
      aggregateType: "PAYMENT",
      aggregateId: paymentId,
      idempotencyKey: `${organizationId}:payment_failed:${paymentId}`,
      actor: actorId ? { id: actorId } : undefined,
      payload: {
        paymentId,
        invoiceId,
        amount,
        currency: currency || "INR",
        invoiceNumber,
        failureReason,
        title: "Payment failed",
        message: `Payment attempt failed for invoice: ${invoiceNumber || invoiceId || ""}`,
      },
      priority: "critical",
      deepLink: `/finance/payments/${paymentId}`,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, paymentId, organizationId }, "Failed to ingest Payment Failed notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts an invoice creation event.
   */
  public static async notifyInvoiceCreated(
    input: InvoiceCreatedInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      invoiceId,
      invoiceNumber,
      amount,
      clientName,
      dueDate,
      createdById,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "INVOICE.CREATED",
      aggregateType: "INVOICE",
      aggregateId: invoiceId,
      idempotencyKey: `${organizationId}:invoice_created:${invoiceId}`,
      actor: (actorId || createdById) ? { id: actorId || createdById } : undefined,
      payload: {
        invoiceId,
        invoiceNumber: invoiceNumber || invoiceId,
        amount,
        clientName,
        dueDate,
        createdById,
        title: "New invoice created",
        message: `Invoice #${invoiceNumber || invoiceId} created for $${amount}`,
      },
      priority: "normal",
      deepLink: `/finance/invoices/${invoiceId}`,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, invoiceId, organizationId }, "Failed to ingest Invoice Created notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }

  /**
   * Adapts an invoice overdue event. Emits with priority 'high'.
   */
  public static async notifyInvoiceOverdue(
    input: InvoiceOverdueInput
  ): Promise<IngestionResponse> {
    const {
      organizationId,
      invoiceId,
      invoiceNumber,
      amount,
      clientName,
      dueDate,
      createdById,
      actorId,
      timestamp,
    } = input;

    const envelope: NotificationEventEnvelope = {
      eventId: crypto.randomUUID(),
      organizationId,
      eventType: "INVOICE.OVERDUE",
      aggregateType: "INVOICE",
      aggregateId: invoiceId,
      idempotencyKey: `${organizationId}:invoice_overdue:${invoiceId}`,
      actor: (actorId || createdById) ? { id: actorId || createdById } : undefined,
      payload: {
        invoiceId,
        invoiceNumber: invoiceNumber || invoiceId,
        amount: amount || 0,
        clientName,
        dueDate,
        createdById,
        title: "Invoice overdue",
        message: `Invoice #${invoiceNumber || invoiceId} is past its due date`,
      },
      priority: "high",
      deepLink: `/finance/invoices/${invoiceId}`,
      timestamp: timestamp || new Date(),
    };

    try {
      return await ingestNotificationEvent(envelope);
    } catch (err: any) {
      logger.error({ err: err?.message, invoiceId, organizationId }, "Failed to ingest Invoice Overdue notification event");
      return {
        success: false,
        eventId: envelope.eventId,
        idempotent: false,
        error: err?.message || "Ingestion failure",
      };
    }
  }
}
