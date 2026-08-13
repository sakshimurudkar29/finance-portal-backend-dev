import { LeadSignalEventStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../shared/logger";
import { getAiLeadSuggestions } from "./ai/leadIntelligenceAdapter.service";
import { scoreLeadIntelligence, saveLeadIntelligenceSnapshot } from "./leadIntelligence.service";

const MAX_ATTEMPTS = 3;

export async function processLeadSignalEvents(limit = 25): Promise<number> {
  await prisma.leadSignalEvent.updateMany({
    where: { status: LeadSignalEventStatus.PROCESSING, availableAt: { lt: new Date(Date.now() - 5 * 60_000) } },
    data: { status: LeadSignalEventStatus.PENDING },
  });
  let processed = 0;
  for (let index = 0; index < limit; index++) {
    const candidate = await prisma.leadSignalEvent.findFirst({
      where: { status: LeadSignalEventStatus.PENDING, availableAt: { lte: new Date() }, eventType: "lead.signal.created" }, orderBy: { createdAt: "asc" }, select: { id: true },
    });
    if (!candidate) break;
    const claim = await prisma.leadSignalEvent.updateMany({ where: { id: candidate.id, status: LeadSignalEventStatus.PENDING }, data: { status: LeadSignalEventStatus.PROCESSING, attempts: { increment: 1 } } });
    if (!claim.count) continue;
    const event = await prisma.leadSignalEvent.findUnique({ where: { id: candidate.id }, include: { signal: true } });
    if (!event) continue;
    try {
      const scoring = await scoreLeadIntelligence(event.signal.organizationId, event.signal.leadId);
      const suggestions = await getAiLeadSuggestions({ leadName: scoring.leadName, fitScore: scoring.fit.score, engagementScore: scoring.engagement.score });
      // This is the first database write after scoring/AI; failures leave prior snapshots untouched.
      await saveLeadIntelligenceSnapshot(event.signal.organizationId, event.signal.leadId, scoring, suggestions, event.signal.id);
      await prisma.leadSignalEvent.update({ where: { id: event.id }, data: { status: LeadSignalEventStatus.PROCESSED, processedAt: new Date(), lastError: null } });
      processed++;
    } catch (error) {
      const lastError = error instanceof Error ? error.message : String(error);
      if (event.attempts >= MAX_ATTEMPTS) {
        await prisma.$transaction(async (tx) => {
          await tx.leadSignalEvent.update({ where: { id: event.id }, data: { status: LeadSignalEventStatus.DEAD_LETTER, lastError } });
          await tx.leadSignalDeadLetter.upsert({
            where: { eventId: event.id }, update: { attempts: event.attempts, lastError },
            create: { eventId: event.id, attempts: event.attempts, lastError, payload: event.signal.payload as Prisma.InputJsonValue },
          });
        });
      } else {
        await prisma.leadSignalEvent.update({ where: { id: event.id }, data: { status: LeadSignalEventStatus.PENDING, lastError, availableAt: new Date(Date.now() + 1_000 * 2 ** event.attempts) } });
      }
      logger.warn({ err: error, eventId: event.id, attempts: event.attempts }, "Lead signal worker failed");
    }
  }
  return processed;
}
