import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { referralsPayloadSchema } from "../../../validators/leadIngestion.validator";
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

export class ReferralsAdapter implements ChannelAdapter {
  readonly channel = "REFERRALS" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "REFERRALS" ||
      s === "REFERRAL" ||
      s === "EMPLOYEE_REFERRAL" ||
      s === "PARTNER_REFERRAL" ||
      s === "AFFILIATE"
    );
  }

  validate(payload: unknown) {
    return referralsPayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const referralCode = input.referralCode || input.referral_code || null;
    const sourceId = context.sourceId || referralCode || null;

    const rawName =
      input.refereeName ||
      input.name ||
      "Referred Lead";

    const { name, firstName, lastName } = splitName(rawName);

    const rawEmail = input.refereeEmail || input.email || null;
    const normalizedEmail = normalizeEmail(rawEmail);

    const rawPhone = input.refereePhone || input.phone || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const company = input.refereeCompany || input.company || null;
    const jobTitle = input.jobTitle || null;
    const city = input.city || null;
    const country = input.country || null;
    const product = input.product || null;
    const budget = normalizeBudget(input.budget);

    const referrerName = input.referrerName || input.referrer_name || null;
    const referrerEmail = input.referrerEmail || input.referrer_email || null;
    const relationship = input.referrerRelationship || null;
    const referralNotes = input.referralNotes || input.notes || null;

    const noteParts = [
      referralNotes,
      referrerName ? `Referred by: ${referrerName}` : null,
      referrerEmail ? `Referrer Email: ${referrerEmail}` : null,
      relationship ? `Relationship: ${relationship}` : null,
      referralCode ? `Referral Code: ${referralCode}` : null,
    ].filter(Boolean);

    const note = noteParts.join(" | ") || null;

    const tags = normalizeTags(input.tags);
    if (!tags.includes("Referral")) {
      tags.push("Referral");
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
      referralCode,
      referrerName,
      referrerEmail,
      referrerRelationship: relationship,
    };

    const resolvedSource = context.source || "REFERRAL";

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
      jobTitle,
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
        preferredChannel: normalizedEmail ? "EMAIL" : "PHONE",
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
