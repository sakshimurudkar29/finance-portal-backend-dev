import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { callsPayloadSchema } from "../../../validators/leadIngestion.validator";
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

export class CallsAdapter implements ChannelAdapter {
  readonly channel = "CALLS" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "CALLS" ||
      s === "CALL" ||
      s === "PHONE_CALL" ||
      s === "TELEPHONY" ||
      s === "TWILIO" ||
      s === "EXOTEL"
    );
  }

  validate(payload: unknown) {
    return callsPayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const sourceId =
      context.sourceId ||
      input.callSid ||
      input.call_sid ||
      null;

    const rawPhone = input.callerPhone || input.caller_phone || input.phone || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const rawName =
      input.callerName ||
      input.name ||
      (normalizedPhone ? `Caller ${normalizedPhone}` : "Inbound Call Lead");

    const { name, firstName, lastName } = splitName(rawName);
    const company = input.company || null;
    const product = input.product || null;
    const budget = normalizeBudget(input.budget);

    const duration =
      typeof input.durationSeconds === "number"
        ? input.durationSeconds
        : typeof input.duration === "number"
        ? input.duration
        : null;

    const outcome = input.outcome || "CONNECTED";
    const recordingUrl = input.recordingUrl || input.recording_url || null;

    const notesSummary = [
      input.notes || input.note || null,
      duration !== null ? `Duration: ${duration}s` : null,
      `Outcome: ${outcome}`,
      recordingUrl ? `Recording: ${recordingUrl}` : null,
    ]
      .filter(Boolean)
      .join(" | ");

    const tags = normalizeTags(input.tags);
    if (!tags.includes("Inbound-Call")) {
      tags.push("Inbound-Call");
    }

    const identityKeys = computeIdentityKeys(
      context.organizationId,
      this.channel,
      sourceId,
      null,
      rawPhone,
      context.eventId
    );

    const sourceMetadata: Record<string, unknown> = {
      callSid: input.callSid || input.call_sid || null,
      calleePhone: input.calleePhone || null,
      durationSeconds: duration,
      outcome,
      recordingUrl,
      agentId: input.agentId || null,
    };

    const resolvedSource = context.source || "INBOUND_CALL";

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
      company,
      industry: null,
      companySize: null,
      jobTitle: null,
      city: null,
      state: null,
      country: null,
      language: null,
      pinCode: null,
      territory: null,
      product,
      budget,
      status: LeadStatus.NEW,
      assignedToId: context.assignedToId || input.agentId || null,
      tags,
      note: notesSummary,
      identityKeys,
      sourceMetadata,
      consent: {
        consentGiven: true,
        consentTimestamp: new Date().toISOString(),
        preferredChannel: "PHONE",
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
