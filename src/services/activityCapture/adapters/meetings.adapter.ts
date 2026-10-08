import { ActivityChannel, ActivityParticipant, NormalizedActivityContract } from "../../../contracts/capturedActivity.contract";
import { meetingIngestionPayloadSchema } from "../../../validators/capturedActivity.validator";
import { ActivityChannelAdapter, ActivityIngestionContext, cleanString, safeDate } from "./base.adapter";
import { normalizeEmail } from "../../../utils/identityNormalization";
import { z } from "zod";

type MeetingInput = z.infer<typeof meetingIngestionPayloadSchema>;

export class MeetingsActivityAdapter implements ActivityChannelAdapter<MeetingInput> {
  readonly channel: ActivityChannel = "MEETINGS";

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return (
      s === "MEETINGS" ||
      s === "MEETING" ||
      s === "ZOOM" ||
      s === "GOOGLE_MEET" ||
      s === "TEAMS" ||
      s.startsWith("MEET")
    );
  }

  validate(payload: unknown): MeetingInput {
    return meetingIngestionPayloadSchema.parse(payload);
  }

  normalize(input: MeetingInput, context: ActivityIngestionContext): NormalizedActivityContract {
    const organizerNorm = input.organizer ? normalizeEmail(input.organizer) || input.organizer : null;

    const participants: ActivityParticipant[] = [];
    if (organizerNorm) {
      participants.push({
        email: organizerNorm,
        role: "ORGANIZER",
        isExternal: false,
      });
    }

    if (Array.isArray(input.attendees)) {
      for (const att of input.attendees) {
        if (typeof att === "string") {
          participants.push({
            email: normalizeEmail(att) || att,
            role: "ATTENDEE",
            isExternal: true,
          });
        } else if (att && typeof att === "object") {
          participants.push({
            name: att.name || null,
            email: normalizeEmail(att.email) || att.email,
            role: "ATTENDEE",
            isExternal: true,
          });
        }
      }
    }

    const occurredAt = safeDate(input.startTime || context.occurredAt, new Date());
    const receivedAt = safeDate(context.receivedAt, new Date());
    const externalId = cleanString(input.meetingId || context.externalId);

    return {
      organizationId: context.organizationId,
      channel: "MEETINGS",
      activityType: "MEETING.HELD",
      source: context.source || input.provider || "MEETINGS",
      externalId,
      occurredAt,
      receivedAt,
      subject: cleanString(input.title),
      content: cleanString(input.transcript || input.summary),
      actor: organizerNorm ? { email: organizerNorm } : null,
      participants,
      customerId: context.customerId || null,
      contactId: context.contactId || null,
      companyId: context.companyId || null,
      dealId: context.dealId || null,
      leadId: context.leadId || null,
      sourceMetadata: {
        meetingId: externalId,
        provider: input.provider || null,
        startTime: input.startTime,
        endTime: input.endTime,
        joinUrl: input.joinUrl || null,
        recordingUrl: input.recordingUrl || null,
        hasTranscript: !!input.transcript,
      },
      rawPayload: input as unknown as Record<string, unknown>,
    };
  }
}

export const meetingsActivityAdapter = new MeetingsActivityAdapter();
