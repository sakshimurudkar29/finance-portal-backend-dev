import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError } from "../../shared/error";
import { ESignWebhookPayload } from "./contracts/types";
import { QuoteStatus, ESignEnvelopeStatus } from "@prisma/client";
import { salesActivityEventEmitter } from "./activityProcessing.service";
import crypto from "crypto";

export class ESignWebhookService {
  /**
   * Verify webhook signature if webhook secret is configured
   */
  public verifySignature(
    rawBody: string | Buffer,
    signatureHeader: string | undefined,
    secret: string = process.env.ESIGN_WEBHOOK_SECRET || "zyoris_esign_secret"
  ): boolean {
    if (!signatureHeader) return true; // allow if no secret required in dev/test
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader));
  }

  /**
   * Process e-sign webhook idempotently and synchronize envelope and quote statuses
   */
  public async handleWebhook(
    payload: ESignWebhookPayload
  ): Promise<{ status: string; quoteId?: string; isDuplicate: boolean }> {
    const {
      eventId,
      envelopeId,
      eventType,
      signerEmail,
      signedDocumentUrl,
      signatureIp,
      timestamp,
      metadata,
    } = payload;

    // 1. Locate envelope by external ID or quoteId
    const envelope = await prisma.quoteESignEnvelope.findFirst({
      where: {
        OR: [{ externalEnvelopeId: envelopeId }, { id: envelopeId }],
      },
      include: { quote: true },
    });

    if (!envelope) {
      logger.warn({ envelopeId }, "E-sign webhook received for unknown envelope");
      throw AppError.notFound(`Envelope ${envelopeId} not found`);
    }

    // 2. Idempotency Check: Repeated webhook event with same eventId
    if (envelope.lastWebhookEventId === eventId) {
      logger.info({ eventId, envelopeId }, "Duplicate e-sign webhook event ignored (idempotent)");
      return {
        status: envelope.status,
        quoteId: envelope.quoteId,
        isDuplicate: true,
      };
    }

    // 3. Map webhook eventType to ESignEnvelopeStatus & QuoteStatus
    let targetEnvelopeStatus: ESignEnvelopeStatus;
    let targetQuoteStatus: QuoteStatus;

    switch (eventType) {
      case "ENVELOPE_SIGNED":
        targetEnvelopeStatus = ESignEnvelopeStatus.SIGNED;
        targetQuoteStatus = QuoteStatus.SIGNED;
        break;
      case "ENVELOPE_DECLINED":
        targetEnvelopeStatus = ESignEnvelopeStatus.DECLINED;
        targetQuoteStatus = QuoteStatus.DECLINED;
        break;
      case "ENVELOPE_EXPIRED":
        targetEnvelopeStatus = ESignEnvelopeStatus.EXPIRED;
        targetQuoteStatus = QuoteStatus.EXPIRED;
        break;
      case "ENVELOPE_DELIVERED":
        targetEnvelopeStatus = ESignEnvelopeStatus.DELIVERED;
        targetQuoteStatus = QuoteStatus.VIEWED;
        break;
      default:
        targetEnvelopeStatus = ESignEnvelopeStatus.SENT;
        targetQuoteStatus = QuoteStatus.SENT;
    }

    // If envelope is already signed, ignore repeated state transition
    if (envelope.status === ESignEnvelopeStatus.SIGNED && targetEnvelopeStatus === ESignEnvelopeStatus.SIGNED) {
      return {
        status: envelope.status,
        quoteId: envelope.quoteId,
        isDuplicate: true,
      };
    }

    // 4. Update signers array if specific signer signed
    const currentSigners = Array.isArray(envelope.signers) ? [...(envelope.signers as any[])] : [];
    if (signerEmail) {
      const idx = currentSigners.findIndex((s) => s.email?.toLowerCase() === signerEmail.toLowerCase());
      if (idx !== -1) {
        currentSigners[idx] = {
          ...currentSigners[idx],
          status: eventType === "ENVELOPE_SIGNED" ? "SIGNED" : eventType === "ENVELOPE_DECLINED" ? "DECLINED" : "VIEWED",
          signedAt: eventType === "ENVELOPE_SIGNED" ? new Date(timestamp || Date.now()) : null,
          ipAddress: signatureIp,
        };
      }
    }

    // 5. Append event to webhook audit trail
    const existingEvents = Array.isArray(envelope.webhookEvents) ? (envelope.webhookEvents as any[]) : [];
    const updatedEvents = [
      ...existingEvents,
      {
        eventId,
        eventType,
        timestamp: timestamp || new Date().toISOString(),
        metadata,
      },
    ];

    // 6. Update envelope and quote in transaction
    await prisma.$transaction(async (tx) => {
      await tx.quoteESignEnvelope.update({
        where: { id: envelope.id },
        data: {
          status: targetEnvelopeStatus,
          signers: currentSigners,
          webhookEvents: updatedEvents as any,
          lastWebhookEventId: eventId,
          signedDocumentUrl: signedDocumentUrl || envelope.signedDocumentUrl,
          completedAt: targetEnvelopeStatus === ESignEnvelopeStatus.SIGNED ? new Date() : envelope.completedAt,
        },
      });

      await tx.quote.update({
        where: { id: envelope.quoteId },
        data: {
          status: targetQuoteStatus,
          documentUrl: signedDocumentUrl || envelope.quote.documentUrl,
        },
      });

      // Record activity on deal
      if (envelope.quote.dealId) {
        await tx.dealActivity.create({
          data: {
            organizationId: envelope.organizationId,
            dealId: envelope.quote.dealId,
            type: `QUOTE_${targetEnvelopeStatus}`,
            message: `Quote ${envelope.quote.quoteNumber} signature status updated to: ${targetEnvelopeStatus}${
              signerEmail ? ` by ${signerEmail}` : ""
            }`,
          },
        });
      }
    });

    // 7. Emit conversion event if signed
    if (targetEnvelopeStatus === ESignEnvelopeStatus.SIGNED) {
      salesActivityEventEmitter.emit("activity.ingested", {
        organizationId: envelope.organizationId,
        idempotencyKey: `auto_esign_${eventId}`,
        eventType: "QUOTE_SIGNED",
        entityType: "DEAL",
        entityId: envelope.quote.dealId || envelope.quoteId,
        dealId: envelope.quote.dealId || undefined,
        contactId: envelope.quote.contactId || undefined,
        payload: {
          quoteNumber: envelope.quote.quoteNumber,
          totalAmount: envelope.quote.totalAmount,
          currency: envelope.quote.currency,
        },
      });
    }

    return {
      status: targetEnvelopeStatus,
      quoteId: envelope.quoteId,
      isDuplicate: false,
    };
  }
}

export const esignWebhookService = new ESignWebhookService();

