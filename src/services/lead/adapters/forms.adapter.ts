import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { formsPayloadSchema } from "../../../validators/leadIngestion.validator";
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

export class FormsAdapter implements ChannelAdapter {
  readonly channel = "FORMS" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "FORMS" ||
      s === "FORM" ||
      s === "WEBSITE_FORM" ||
      s === "FACEBOOK_LEADS" ||
      s === "GOOGLE_LEADS" ||
      s === "LANDING_PAGE" ||
      s === "META_LEADS"
    );
  }

  validate(payload: unknown) {
    return formsPayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const sourceId =
      context.sourceId ||
      input.submissionId ||
      input.formId ||
      null;

    const rawName =
      input.name ||
      input.fullName ||
      input.full_name ||
      [input.firstName || input.first_name, input.lastName || input.last_name]
        .filter(Boolean)
        .join(" ") ||
      "Form Inbound Lead";

    const { name, firstName, lastName } = splitName(rawName);

    const rawEmail = input.email || null;
    const normalizedEmail = normalizeEmail(rawEmail);

    const rawPhone = input.phone || input.phone_number || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const company = input.company || input.company_name || null;
    const jobTitle = input.jobTitle || input.job_title || null;
    const city = input.city || null;
    const state = input.state || null;
    const country = input.country || null;
    const pinCode = input.pinCode || input.postal_code || null;
    const territory = input.territory || null;
    const product = input.product || null;
    const budget = normalizeBudget(input.budget);

    const note = input.message || input.note || null;
    const tags = normalizeTags(input.tags);
    if (!tags.includes("Form-Inbound")) {
      tags.push("Form-Inbound");
    }

    const consentGiven =
      input.consentGiven === true ||
      input.consentGiven === "true" ||
      input.consentGiven === "1";

    const identityKeys = computeIdentityKeys(
      context.organizationId,
      this.channel,
      sourceId,
      rawEmail,
      rawPhone,
      context.eventId
    );

    const sourceMetadata: Record<string, unknown> = {
      formId: input.formId || null,
      submissionId: input.submissionId || null,
      utmSource: input.utmSource || input.utm_source || null,
      utmMedium: input.utmMedium || input.utm_medium || null,
      utmCampaign: input.utmCampaign || input.utm_campaign || null,
      industry: input.industry || null,
      companySize: input.companySize || null,
    };

    const resolvedSource =
      context.source ||
      (input.formId ? `FORM_${input.formId}` : "WEBSITE_FORM");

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
      industry: input.industry || null,
      companySize: input.companySize || null,
      jobTitle,
      city,
      state,
      country,
      language: null,
      pinCode,
      territory,
      product,
      budget,
      status: LeadStatus.NEW,
      assignedToId: context.assignedToId || null,
      tags,
      note,
      identityKeys,
      sourceMetadata,
      consent: {
        consentGiven,
        consentTimestamp: consentGiven ? new Date().toISOString() : null,
        preferredChannel: normalizedPhone ? "PHONE" : "EMAIL",
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
