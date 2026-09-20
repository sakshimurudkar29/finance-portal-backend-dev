import { prisma } from "../../lib/prisma";
import {
  NotificationEventEnvelope,
  NotificationEventEnvelopeSchema,
  OrchestratorResult,
} from "../../contracts/notificationEvent.contract";
import { runNotificationOrchestrator } from "./notificationOrchestrator.service";
import { notificationMetrics } from "./notificationMetrics.service";

export interface IngestionResponse {
  success: boolean;
  eventId: string;
  idempotent: boolean;
  result?: OrchestratorResult;
  error?: string;
}

/**
 * Event Ingestion Service:
 * Validates, checks idempotency, persists to notification_events, and triggers the orchestrator.
 */
export async function ingestNotificationEvent(rawInput: unknown): Promise<IngestionResponse> {
  notificationMetrics.recordIngest();

  // 1. Zod contract validation
  const parseResult = NotificationEventEnvelopeSchema.safeParse(rawInput);
  if (!parseResult.success) {
    const errorDetails = parseResult.error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ");
    return {
      success: false,
      eventId: (rawInput as any)?.eventId || "unknown",
      idempotent: false,
      error: `Validation Error: ${errorDetails}`,
    };
  }

  const event: NotificationEventEnvelope = parseResult.data;
  const { organizationId, eventId, idempotencyKey } = event;

  // 2. Idempotency Check: check if already processed
  let existingEvent: any = null;
  try {
    existingEvent = await (prisma as any).notificationEvent.findFirst({
      where: {
        OR: [
          { eventId },
          { organizationId, idempotencyKey },
        ],
      },
    });
  } catch {
    // If table not migrated yet, fallback gracefully
  }

  if (existingEvent) {
    if (existingEvent.status === "PROCESSED") {
      notificationMetrics.recordSkippedDuplicate();
      return {
        success: true,
        eventId: existingEvent.eventId,
        idempotent: true,
        result: {
          eventId: existingEvent.eventId,
          status: "SKIPPED_DUPLICATE",
          reason: "Event was already ingested and processed previously (Idempotent response)",
          recipientCount: 0,
          notificationsCreated: [],
        },
      };
    }
  }

  // 3. Persist Event record (Pending status)
  let savedEventId = eventId;
  try {
    const createdEvent = await (prisma as any).notificationEvent.create({
      data: {
        eventId: event.eventId,
        organizationId: event.organizationId,
        eventType: event.eventType,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
        actorId: event.actor?.id || null,
        payload: event.payload as any,
        idempotencyKey: event.idempotencyKey,
        status: "PENDING",
      },
    });
    savedEventId = createdEvent.id;
  } catch {
    // Fallback if table not ready
  }

  // 4. Trigger Orchestrator Pipeline
  try {
    const result = await runNotificationOrchestrator(event);
    notificationMetrics.recordProcessed(result.notificationsCreated.length);

    // Update event record to PROCESSED
    try {
      await (prisma as any).notificationEvent.update({
        where: { eventId: event.eventId },
        data: {
          status: "PROCESSED",
          processedAt: new Date(),
        },
      });
    } catch {}

    return {
      success: true,
      eventId: event.eventId,
      idempotent: false,
      result,
    };
  } catch (err: any) {
    notificationMetrics.recordFailed();
    // Update event record to FAILED
    try {
      await (prisma as any).notificationEvent.update({
        where: { eventId: event.eventId },
        data: {
          status: "FAILED",
          error: err?.message || String(err),
        },
      });
    } catch {}

    return {
      success: false,
      eventId: event.eventId,
      idempotent: false,
      error: err?.message || "Failed to process notification event",
    };
  }
}
