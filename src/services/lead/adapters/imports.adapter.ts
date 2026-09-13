import { LeadStatus } from "@prisma/client";
import { NormalizedLeadContract } from "../../../contracts/leadIngestion.contract";
import { importsPayloadSchema } from "../../../validators/leadIngestion.validator";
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

export class ImportsAdapter implements ChannelAdapter {
  readonly channel = "IMPORTS" as const;

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "IMPORTS" ||
      s === "IMPORT" ||
      s === "CSV" ||
      s === "EXCEL" ||
      s === "SPREADSHEET" ||
      s === "BATCH_IMPORT"
    );
  }

  validate(payload: unknown) {
    return importsPayloadSchema.parse(payload);
  }

  normalize(
    rawInput: unknown,
    context: LeadIngestionContext
  ): NormalizedLeadContract {
    const input = this.validate(rawInput);
    const batchId = input.importBatchId || input.batchId || null;
    const rowIndex = input.rowIndex !== undefined ? String(input.rowIndex) : null;
    const sourceId =
      context.sourceId ||
      (batchId && rowIndex !== null ? `${batchId}:row_${rowIndex}` : batchId || null);

    const rawName =
      input.name ||
      input.fullName ||
      [input.firstName, input.lastName].filter(Boolean).join(" ") ||
      "Imported Lead";

    const { name, firstName, lastName } = splitName(rawName);

    const rawEmail = input.email || null;
    const normalizedEmail = normalizeEmail(rawEmail);

    const rawPhone = input.phone || null;
    const normalizedPhone = normalizePhone(rawPhone);

    const company = input.company || null;
    const jobTitle = input.jobTitle || null;
    const industry = input.industry || null;
    const city = input.city || null;
    const state = input.state || null;
    const country = input.country || null;
    const pinCode = input.pinCode || null;
    const territory = input.territory || null;
    const product = input.product || null;
    const budget = normalizeBudget(input.budget);

    const note = input.note || null;
    const tags = normalizeTags(input.tags);
    if (!tags.includes("CSV-Import")) {
      tags.push("CSV-Import");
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
      importBatchId: batchId,
      rowIndex: input.rowIndex !== undefined ? Number(input.rowIndex) : null,
      fileName: input.fileName || null,
    };

    const resolvedSource = context.source || "CSV_IMPORT";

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
      industry,
      companySize: null,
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
      assignedToId: context.assignedToId || input.assignedToId || null,
      tags,
      note,
      identityKeys,
      sourceMetadata,
      consent: {
        consentGiven: false,
        consentTimestamp: null,
        preferredChannel: normalizedEmail ? "EMAIL" : "PHONE",
        doNotContact: false,
      },
      receivedAt: context.receivedAt || new Date(),
    };
  }
}
