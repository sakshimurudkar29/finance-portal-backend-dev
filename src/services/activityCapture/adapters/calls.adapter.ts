import { ActivityChannel, ActivityParticipant, NormalizedActivityContract } from "../../../contracts/capturedActivity.contract";
import { callIngestionPayloadSchema } from "../../../validators/capturedActivity.validator";
import { ActivityChannelAdapter, ActivityIngestionContext, cleanString, safeDate } from "./base.adapter";
import { normalizePhone } from "../../../utils/identityNormalization";
import { z } from "zod";

type CallInput = z.infer<typeof callIngestionPayloadSchema>;

export class CallsActivityAdapter implements ActivityChannelAdapter<CallInput> {
  readonly channel: ActivityChannel = "CALLS";

  supports(sourceOrChannel: string): boolean {
    const s = sourceOrChannel.toUpperCase();
    return s === "CALLS" || s === "CALL" || s === "TWILIO" || s === "VOIP" || s.startsWith("CALL");
  }

  validate(payload: unknown): CallInput {
    return callIngestionPayloadSchema.parse(payload);
  }

  normalize(input: CallInput, context: ActivityIngestionContext): NormalizedActivityContract {
    const callerNorm = normalizePhone(input.caller) || input.caller;
    const calleeNorm = normalizePhone(input.callee) || input.callee;

    const isOutbound = input.direction === "OUTBOUND";
    const externalPartyPhone = isOutbound ? calleeNorm : callerNorm;

    const participants: ActivityParticipant[] = [
      {
        phone: callerNorm,
        role: "CALLER",
        isExternal: !isOutbound,
      },
      {
        phone: calleeNorm,
        role: "CALLEE",
        isExternal: isOutbound,
      },
    ];

    const occurredAt = safeDate(input.occurredAt || context.occurredAt, new Date());
    const receivedAt = safeDate(context.receivedAt, new Date());
    const externalId = cleanString(input.callSid || input.callId || context.externalId);

    return {
      organizationId: context.organizationId,
      channel: "CALLS",
      activityType: "CALL.LOGGED",
      source: context.source || "CALLS",
      externalId,
      occurredAt,
      receivedAt,
      subject: `Call with ${externalPartyPhone} (${input.direction})`,
      content: cleanString(input.notes),
      actor: {
        phone: callerNorm,
      },
      participants,
      customerId: context.customerId || null,
      contactId: context.contactId || null,
      companyId: context.companyId || null,
      dealId: context.dealId || null,
      leadId: context.leadId || null,
      sourceMetadata: {
        callSid: externalId,
        direction: input.direction,
        duration: input.duration,
        status: input.status,
        recordingUrl: input.recordingUrl || null,
      },
      rawPayload: input as unknown as Record<string, unknown>,
    };
  }
}

export const callsActivityAdapter = new CallsActivityAdapter();
