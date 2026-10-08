import { ActivityChannel, ActivityParticipant, NormalizedActivityContract } from "../../../contracts/capturedActivity.contract";
import { calendarIngestionPayloadSchema } from "../../../validators/capturedActivity.validator";
import { ActivityChannelAdapter, ActivityIngestionContext, cleanString, safeDate, toArray } from "./base.adapter";
import { normalizeEmail } from "../../../utils/identityNormalization";
import { z } from "zod";

type CalendarInput = z.infer<typeof calendarIngestionPayloadSchema>;

export class CalendarActivityAdapter implements ActivityChannelAdapter<CalendarInput> {
  readonly channel: ActivityChannel = "CALENDAR";

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return s === "CALENDAR" || s === "GOOGLE_CALENDAR" || s === "OUTLOOK_CALENDAR" || s.startsWith("CALENDAR");
  }

  validate(payload: unknown): CalendarInput {
    return calendarIngestionPayloadSchema.parse(payload);
  }

  normalize(input: CalendarInput, context: ActivityIngestionContext): NormalizedActivityContract {
    const organizerNorm = normalizeEmail(input.organizer) || input.organizer;
    const attendees = toArray(input.attendees);

    const participants: ActivityParticipant[] = [
      {
        email: organizerNorm,
        role: "ORGANIZER",
        isExternal: false,
      },
      ...attendees.map((att) => ({
        email: normalizeEmail(att) || att,
        role: "ATTENDEE",
        isExternal: true,
      })),
    ];

    const occurredAt = safeDate(input.startTime || context.occurredAt, new Date());
    const receivedAt = safeDate(context.receivedAt, new Date());
    const externalId = cleanString(input.eventId || context.externalId);

    return {
      organizationId: context.organizationId,
      channel: "CALENDAR",
      activityType: "CALENDAR.EVENT",
      source: context.source || "CALENDAR",
      externalId,
      occurredAt,
      receivedAt,
      subject: cleanString(input.title),
      content: cleanString(input.description),
      actor: {
        email: organizerNorm,
      },
      participants,
      customerId: context.customerId || null,
      contactId: context.contactId || null,
      companyId: context.companyId || null,
      dealId: context.dealId || null,
      leadId: context.leadId || null,
      sourceMetadata: {
        eventId: externalId,
        startTime: input.startTime,
        endTime: input.endTime,
        location: input.location || null,
        meetingLink: input.meetingLink || null,
      },
      rawPayload: input as unknown as Record<string, unknown>,
    };
  }
}

export const calendarActivityAdapter = new CalendarActivityAdapter();
