import { ActivityChannel, ActivityParticipant, NormalizedActivityContract } from "../../../contracts/capturedActivity.contract";
import { whatsappIngestionPayloadSchema } from "../../../validators/capturedActivity.validator";
import { ActivityChannelAdapter, ActivityIngestionContext, cleanString, safeDate } from "./base.adapter";
import { normalizePhone } from "../../../utils/identityNormalization";
import { z } from "zod";

type WhatsAppInput = z.infer<typeof whatsappIngestionPayloadSchema>;

export class WhatsAppActivityAdapter implements ActivityChannelAdapter<WhatsAppInput> {
  readonly channel: ActivityChannel = "WHATSAPP";

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return s === "WHATSAPP" || s === "META_WHATSAPP" || s.startsWith("WHATSAPP");
  }

  validate(payload: unknown): WhatsAppInput {
    return whatsappIngestionPayloadSchema.parse(payload);
  }

  normalize(input: WhatsAppInput, context: ActivityIngestionContext): NormalizedActivityContract {
    const fromPhone = normalizePhone(input.from) || input.from;
    const toPhone = input.to ? normalizePhone(input.to) || input.to : null;

    const isInbound = input.direction === "INBOUND";

    const participants: ActivityParticipant[] = [
      {
        phone: fromPhone,
        role: isInbound ? "SENDER" : "AGENT",
        isExternal: isInbound,
      },
    ];

    if (toPhone) {
      participants.push({
        phone: toPhone,
        role: isInbound ? "RECIPIENT" : "CUSTOMER",
        isExternal: !isInbound,
      });
    }

    const occurredAt = safeDate(input.occurredAt || context.occurredAt, new Date());
    const receivedAt = safeDate(context.receivedAt, new Date());
    const externalId = cleanString(input.metaMessageId || input.messageId || context.externalId);

    return {
      organizationId: context.organizationId,
      channel: "WHATSAPP",
      activityType: isInbound ? "WHATSAPP.RECEIVED" : "WHATSAPP.SENT",
      source: context.source || "META_WHATSAPP",
      externalId,
      occurredAt,
      receivedAt,
      subject: `WhatsApp ${input.direction.toLowerCase()} message`,
      content: cleanString(input.text),
      actor: {
        phone: fromPhone,
      },
      participants,
      customerId: context.customerId || null,
      contactId: context.contactId || null,
      companyId: context.companyId || null,
      dealId: context.dealId || null,
      leadId: context.leadId || null,
      sourceMetadata: {
        metaMessageId: externalId,
        direction: input.direction,
        mediaUrl: input.mediaUrl || null,
      },
      rawPayload: input as unknown as Record<string, unknown>,
    };
  }
}

export const whatsAppActivityAdapter = new WhatsAppActivityAdapter();
