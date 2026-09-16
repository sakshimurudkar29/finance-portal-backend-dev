import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { whatsappPayloadSchema } from "../../../validators/leadIngestion.validator";
import {
  ChannelAdapter,
  computeIdentityKeys,
  LeadIngestionContext,
  normalizeBudget,
  normalizePhone,
  normalizeTags,
  splitName,
} from "./base.adapter";

export class WhatsAppAdapter implements ChannelAdapter {
  readonly channel = "WHATSAPP" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "WHATSAPP" ||
      s === "WHATSAPP_CLOUD" ||
      s === "META_WHATSAPP" ||
      s === "WA"
    );
  }

  validate(payload: unknown) {
    return whatsappPayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const sourceId =
      context.sourceId ||
      input.metaMessageId ||
      input.messageId ||
      input.id ||
      null;

    const rawPhone = input.phoneNumber || input.phone || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const extracted = input.extractedData || {};
    const extractedCity = typeof extracted.city === "string" ? extracted.city : null;
    const extractedProject = typeof extracted.project === "string" ? extracted.project : null;
    const extractedInterest = typeof extracted.interest === "string" ? extracted.interest : null;
    const extractedBudget = normalizeBudget(extracted.budget);

    const rawName =
      input.customerName ||
      input.name ||
      (typeof extracted.name === "string" ? extracted.name : null) ||
      (normalizedPhone ? `WhatsApp ${normalizedPhone}` : "WhatsApp Lead");

    const { name, firstName, lastName } = splitName(rawName);

    const rawMessage = input.message || input.text || null;
    const tags = normalizeTags(input.tags);
    if (!tags.includes("WhatsApp-Inbound")) {
      tags.push("WhatsApp-Inbound");
    }

    const consentGiven =
      input.consentGiven === true ||
      input.consentGiven === "true" ||
      input.consentGiven === "1";

    const identityKeys = computeIdentityKeys(
      context.organizationId,
      this.channel,
      sourceId,
      null,
      rawPhone,
      context.eventId
    );

    const sourceMetadata: Record<string, unknown> = {
      metaMessageId: input.metaMessageId || input.messageId || null,
      metaPhoneNumberId: input.metaPhoneNumberId || null,
      aiConfidence: input.aiConfidence ?? null,
      extractedData: extracted,
    };

    const resolvedSource = context.source || "WHATSAPP_CLOUD";

    return {
      organizationId: context.organizationId,
      channel: this.channel,
      source: resolvedSource,
      sourceId,
      eventId: context.eventId || null,
      name,
      firstName,
      lastName,
      email: null,
      normalizedEmail: null,
      phone: rawPhone,
      normalizedPhone,
      company: null,
      industry: null,
      companySize: null,
      jobTitle: null,
      city: extractedCity,
      state: null,
      country: null,
      language: null,
      pinCode: null,
      territory: null,
      product: extractedProject || extractedInterest || null,
      budget: extractedBudget,
      status: LeadStatus.NEW,
      assignedToId: context.assignedToId || null,
      tags,
      note: rawMessage,
      identityKeys,
      sourceMetadata,
      consent: {
        consentGiven,
        consentTimestamp: consentGiven ? new Date().toISOString() : null,
        preferredChannel: input.preferredChannel || "WHATSAPP",
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
