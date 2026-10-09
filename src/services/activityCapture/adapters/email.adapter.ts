import { ActivityChannel, ActivityParticipant, NormalizedActivityContract } from "../../../contracts/capturedActivity.contract";
import { emailIngestionPayloadSchema } from "../../../validators/capturedActivity.validator";
import { ActivityChannelAdapter, ActivityIngestionContext, cleanString, safeDate, toArray } from "./base.adapter";
import { normalizeEmail } from "../../../utils/identityNormalization";
import { z } from "zod";

type EmailInput = z.infer<typeof emailIngestionPayloadSchema>;

export class EmailActivityAdapter implements ActivityChannelAdapter<EmailInput> {
  readonly channel: ActivityChannel = "EMAIL";

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return s === "EMAIL" || s === "GMAIL" || s === "OUTLOOK" || s.startsWith("EMAIL");
  }

  validate(payload: unknown): EmailInput {
    return emailIngestionPayloadSchema.parse(payload);
  }

  normalize(input: EmailInput, context: ActivityIngestionContext): NormalizedActivityContract {
    const fromEmail = normalizeEmail(input.from) || input.from;
    const toEmails = Array.isArray(input.to) ? input.to : [input.to];
    const ccEmails = toArray(input.cc);
    const bccEmails = toArray(input.bcc);

    const participants: ActivityParticipant[] = [
      {
        email: fromEmail,
        role: "FROM",
        isExternal: true,
      },
      ...toEmails.map((e) => ({
        email: normalizeEmail(e) || e,
        role: "TO",
        isExternal: false,
      })),
      ...ccEmails.map((e) => ({
        email: normalizeEmail(e) || e,
        role: "CC",
        isExternal: false,
      })),
      ...bccEmails.map((e) => ({
        email: normalizeEmail(e) || e,
        role: "BCC",
        isExternal: false,
      })),
    ];

    const occurredAt = safeDate(input.occurredAt || context.occurredAt, new Date());
    const receivedAt = safeDate(context.receivedAt, new Date());
    const externalId = cleanString(input.messageId || context.externalId);

    return {
      organizationId: context.organizationId,
      channel: "EMAIL",
      activityType: "EMAIL.RECEIVED",
      source: context.source || "EMAIL",
      externalId,
      occurredAt,
      receivedAt,
      subject: cleanString(input.subject),
      content: cleanString(input.body),
      actor: {
        email: fromEmail,
      },
      participants,
      customerId: context.customerId || null,
      contactId: context.contactId || null,
      companyId: context.companyId || null,
      dealId: context.dealId || null,
      leadId: context.leadId || null,
      sourceMetadata: {
        threadId: input.threadId || null,
        messageId: externalId,
        recipientCount: toEmails.length,
      },
      rawPayload: input as unknown as Record<string, unknown>,
    };
  }
}

export const emailActivityAdapter = new EmailActivityAdapter();
