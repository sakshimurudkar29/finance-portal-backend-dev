import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { websitePayloadSchema } from "../../../validators/leadIngestion.validator";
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

export class WebsiteAdapter implements ChannelAdapter {
  readonly channel = "WEBSITE" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return s === "WEBSITE" || s === "WEB" || s === "PORTAL" || s === "LANDING_PAGE";
  }

  validate(payload: unknown) {
    return websitePayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const sourceId =
      context.sourceId ||
      input.visitorId ||
      input.sessionId ||
      null;

    const rawName = input.name || input.fullName || "Website Visitor Lead";
    const { name, firstName, lastName } = splitName(rawName);

    const rawEmail = input.email || null;
    const normalizedEmail = normalizeEmail(rawEmail);

    const rawPhone = input.phone || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const company = input.company || null;
    const jobTitle = input.jobTitle || null;
    const city = input.city || null;
    const country = input.country || null;
    const territory = input.territory || null;
    const product = input.product || null;
    const budget = normalizeBudget(input.budget);

    const note = input.note || input.message || null;
    const tags = normalizeTags(input.tags);
    if (!tags.includes("Website-Inbound")) {
      tags.push("Website-Inbound");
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
      visitorId: input.visitorId || null,
      sessionId: input.sessionId || null,
      pageUrl: input.pageUrl || input.page_url || null,
      referrer: input.referrer || null,
      utmSource: input.utmSource || input.utm_source || null,
      utmMedium: input.utmMedium || input.utm_medium || null,
      utmCampaign: input.utmCampaign || input.utm_campaign || null,
    };

    const resolvedSource = context.source || "WEBSITE";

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
        preferredChannel: input.preferredChannel || (normalizedEmail ? "EMAIL" : "PHONE"),
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
