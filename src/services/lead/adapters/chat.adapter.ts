import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { chatPayloadSchema } from "../../../validators/leadIngestion.validator";
import {
  ChannelAdapter,
  computeIdentityKeys,
  LeadIngestionContext,
  normalizeBudget,
  normalizeEmail,
  normalizePhone,
  normalizeTags,
  splitName,
} from "./base.adapter";

export class ChatAdapter implements ChannelAdapter {
  readonly channel = "CHAT" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "CHAT" ||
      s === "LIVE_CHAT" ||
      s === "CHATBOT" ||
      s === "BOT" ||
      s === "INTERCOM" ||
      s === "DRIFT"
    );
  }

  validate(payload: unknown) {
    return chatPayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const sourceId =
      context.sourceId ||
      input.sessionId ||
      input.session_id ||
      input.messageId ||
      null;

    const rawName =
      input.visitorName ||
      input.name ||
      "Chat Visitor Lead";

    const { name, firstName, lastName } = splitName(rawName);

    const rawEmail = input.email || null;
    const normalizedEmail = normalizeEmail(rawEmail);

    const rawPhone = input.phone || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const company = input.company || null;
    const city = input.city || null;
    const country = input.country || null;
    const product = input.product || null;
    const budget = normalizeBudget(input.budget);

    const note =
      input.transcriptSummary ||
      input.transcript ||
      input.initialQuery ||
      input.initial_query ||
      null;

    const tags = normalizeTags(input.tags);
    if (!tags.includes("Chat-Inbound")) {
      tags.push("Chat-Inbound");
    }

    const identityKeys = computeIdentityKeys(
      context.organizationId,
      this.channel,
      sourceId,
      rawEmail,
      rawPhone,
      context.eventId
    );

    const sourceMetadata: Record<string, unknown> = {
      sessionId: input.sessionId || input.session_id || null,
      messageId: input.messageId || null,
      initialQuery: input.initialQuery || input.initial_query || null,
    };

    const resolvedSource = context.source || "LIVE_CHAT";

    return {
      organizationId: context.organizationId,
      channel: this.channel,
      source: resolvedSource,
      sourceId,
      eventId: context.eventId || null,
      name,
      firstName,
      lastName,
      email: rawEmail,
      normalizedEmail,
      phone: rawPhone,
      normalizedPhone,
      company,
      industry: null,
      companySize: null,
      jobTitle: null,
      city,
      state: null,
      country,
      language: null,
      pinCode: null,
      territory: null,
      product,
      budget,
      status: LeadStatus.NEW,
      assignedToId: context.assignedToId || null,
      tags,
      note,
      identityKeys,
      sourceMetadata,
      consent: {
        consentGiven: true,
        consentTimestamp: new Date().toISOString(),
        preferredChannel: "CHAT",
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
