import crypto from "crypto";
import { prisma } from "../../lib/prisma";
import { LeadSignal, LeadSignalSource } from "@prisma/client";
import { timelineExtractionService } from "./timelineExtraction.service";

type TimelineSourceType = "EMAIL" | "WHATSAPP" | "CALL" | "MEETING";

const SOURCE_TYPE_TO_SIGNAL_SOURCE: Record<TimelineSourceType, LeadSignalSource> = {
  EMAIL: LeadSignalSource.EMAIL,
  WHATSAPP: LeadSignalSource.WHATSAPP,
  CALL: LeadSignalSource.CALL,
  MEETING: LeadSignalSource.MEETING,
};

function buildIdempotencyKey(leadId: string, sourceType: string, evidence: string): string {
  return crypto
    .createHash("sha256")
    .update(`timeline:${leadId}:${sourceType}:${evidence}`)
    .digest("hex");
}

/**
 * Runs timeline extraction on a transcript and persists the detected
 * timeline (if any) as a LeadSignal row. Throws on failure — use this
 * from API endpoints that need to return the result.
 */
export async function extractAndPersistTimeline(params: {
  organizationId: string;
  leadId: string;
  sourceText: string;
  sourceType: TimelineSourceType;
}): Promise<LeadSignal | null> {
  const { organizationId, leadId, sourceText, sourceType } = params;

  if (!sourceText || sourceText.trim().length === 0) {
    return null;
  }

  const timeline = await timelineExtractionService.extractTimeline(sourceText, sourceType);

  if (!timeline) {
    return null;
  }

  const idempotencyKey = buildIdempotencyKey(leadId, sourceType, timeline.evidence);

  const signal = await prisma.leadSignal.upsert({
    where: { idempotencyKey },
    update: {},
    create: {
      organizationId,
      leadId,
      source: SOURCE_TYPE_TO_SIGNAL_SOURCE[sourceType],
      eventType: "TIMELINE_DETECTED",
      occurredAt: new Date(),
      idempotencyKey,
      payload: {
        isoDate: timeline.isoDate,
        relativePeriod: timeline.relativePeriod,
        evidence: timeline.evidence,
        confidence: timeline.confidence,
        sourceType,
      },
    },
  });

  return signal;
}

/**
 * Fetches the most recently saved timeline signal for a lead.
 */
export async function getSavedTimeline(organizationId: string, leadId: string) {
  return prisma.leadSignal.findFirst({
    where: {
      organizationId,
      leadId,
      eventType: "TIMELINE_DETECTED",
    },
    orderBy: { occurredAt: "desc" },
  });
}