import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { AppError } from "../../shared/error";
import {
  ActivityIngestPayload,
  ActivityProcessingResultDto,
  ActivityTimelineFilterDto,
} from "./contracts/types";
import { ActivityEventStatus, ActivityEntityType, Prisma } from "@prisma/client";
import { EventEmitter } from "events";

export const salesActivityEventEmitter = new EventEmitter();

export class ActivityProcessingService {
  /**
   * Ingest an activity event idempotently and connect to CRM timeline.
   * If the (organizationId, idempotencyKey) already exists, returns existing record.
   */
  public async ingestActivity(
    organizationId: string,
    payload: ActivityIngestPayload
  ): Promise<ActivityProcessingResultDto> {
    const {
      idempotencyKey,
      eventType,
      entityType,
      entityId,
      dealId,
      contactId,
      leadId,
      actorId,
      actorType,
      payload: eventPayload,
    } = payload;

    // 1. Idempotency Check
    const existing = await prisma.normalizedActivityEvent.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId,
          idempotencyKey,
        },
      },
    });

    if (existing) {
      logger.info(
        { organizationId, idempotencyKey, eventId: existing.id },
        "Normalized activity event already processed (idempotent duplicate)"
      );
      return {
        id: existing.id,
        organizationId: existing.organizationId,
        idempotencyKey: existing.idempotencyKey,
        eventType: existing.eventType,
        entityType: existing.entityType,
        entityId: existing.entityId,
        status: existing.status,
        processedAt: existing.processedAt,
        isDuplicate: true,
        error: existing.lastError,
      };
    }

    // 2. Validate referenced entities if provided
    if (dealId) {
      const deal = await prisma.deal.findFirst({
        where: { id: dealId, organizationId },
        select: { id: true },
      });
      if (!deal) {
        throw AppError.notFound(`Deal ${dealId} not found in organization`);
      }
    }

    if (contactId) {
      const contact = await prisma.contact.findFirst({
        where: { id: contactId, organizationId },
        select: { id: true },
      });
      if (!contact) {
        throw AppError.notFound(`Contact ${contactId} not found in organization`);
      }
    }

    if (leadId) {
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId },
        select: { id: true },
      });
      if (!lead) {
        throw AppError.notFound(`Lead ${leadId} not found in organization`);
      }
    }

    // 3. Atomically create normalized event and append to CRM timeline
    let normalizedEvent: any = null;
    let timelineEventId: string | undefined = undefined;

    try {
      normalizedEvent = await prisma.$transaction(async (tx) => {
        // Record normalized activity event
        const record = await tx.normalizedActivityEvent.create({
          data: {
            organizationId,
            idempotencyKey,
            eventType,
            entityType,
            entityId,
            dealId,
            contactId,
            leadId,
            actorId,
            actorType: actorType || "USER",
            payload: (eventPayload ?? {}) as Prisma.InputJsonValue,
            status: ActivityEventStatus.PROCESSED,
            processedAt: new Date(),
          },
        });

        // Mirror to general Activity table if entity maps to ActivityEntityType
        const validEntityTypes: ActivityEntityType[] = ["LEAD", "DEAL", "CONTACT", "COMPANY"];
        if (validEntityTypes.includes(entityType as ActivityEntityType)) {
          const act = await tx.activity.create({
            data: {
              organizationId,
              entityType: entityType as ActivityEntityType,
              entityId,
              type: eventType,
              message:
                (eventPayload as any)?.message ||
                `Sales execution event: ${eventType} recorded for ${entityType} ${entityId}`,
              createdById: actorId,
              metadata: {
                idempotencyKey,
                salesEventId: record.id,
                ...eventPayload,
              },
            },
          });
          timelineEventId = act.id;
        }

        // If dealId is present, also mirror to DealActivity
        if (dealId) {
          await tx.dealActivity.create({
            data: {
              organizationId,
              dealId,
              type: eventType,
              message:
                (eventPayload as any)?.message ||
                `Activity [${eventType}] logged via Sales Execution`,
            },
          });
        }

        return record;
      });

      // 4. Emit internal event for sequence / worker reactive processing
      salesActivityEventEmitter.emit("activity.ingested", {
        organizationId,
        idempotencyKey,
        eventType,
        entityType,
        entityId,
        dealId,
        contactId,
        leadId,
        payload: eventPayload,
        timestamp: normalizedEvent.createdAt,
      });

      return {
        id: normalizedEvent.id,
        organizationId: normalizedEvent.organizationId,
        idempotencyKey: normalizedEvent.idempotencyKey,
        eventType: normalizedEvent.eventType,
        entityType: normalizedEvent.entityType,
        entityId: normalizedEvent.entityId,
        status: normalizedEvent.status,
        processedAt: normalizedEvent.processedAt,
        timelineEventId,
        isDuplicate: false,
      };
    } catch (error: any) {
      logger.error({ err: error, organizationId, idempotencyKey }, "Failed to process activity event");

      // Attempt to save as FAILED if not created
      try {
        const failedRecord = await prisma.normalizedActivityEvent.upsert({
          where: {
            organizationId_idempotencyKey: {
              organizationId,
              idempotencyKey,
            },
          },
          update: {
            status: ActivityEventStatus.FAILED,
            lastError: error instanceof Error ? error.message : String(error),
          },
          create: {
            organizationId,
            idempotencyKey,
            eventType,
            entityType,
            entityId,
            dealId,
            contactId,
            leadId,
            payload: (eventPayload ?? {}) as Prisma.InputJsonValue,
            status: ActivityEventStatus.FAILED,
            lastError: error instanceof Error ? error.message : String(error),
          },
        });

        return {
          id: failedRecord.id,
          organizationId: failedRecord.organizationId,
          idempotencyKey: failedRecord.idempotencyKey,
          eventType: failedRecord.eventType,
          entityType: failedRecord.entityType,
          entityId: failedRecord.entityId,
          status: ActivityEventStatus.FAILED,
          processedAt: null,
          isDuplicate: false,
          error: failedRecord.lastError,
        };
      } catch (upsertErr) {
        throw error;
      }
    }
  }

  /**
   * Retrieve normalized timeline items for a deal, contact, or lead
   */
  public async getTimeline(
    organizationId: string,
    filter: ActivityTimelineFilterDto
  ) {
    const where: any = { organizationId };

    if (filter.dealId) where.dealId = filter.dealId;
    if (filter.contactId) where.contactId = filter.contactId;
    if (filter.leadId) where.leadId = filter.leadId;
    if (filter.eventType) where.eventType = filter.eventType;

    const limit = filter.limit || 20;

    const items = await prisma.normalizedActivityEvent.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit + 1,
      ...(filter.cursor
        ? {
            skip: 1,
            cursor: { id: filter.cursor },
          }
        : {}),
    });

    const hasNext = items.length > limit;
    const data = hasNext ? items.slice(0, limit) : items;
    const nextCursor = hasNext ? data[data.length - 1].id : null;

    return {
      items: data,
      pagination: {
        limit,
        hasNext,
        nextCursor,
      },
    };
  }
}

export const activityProcessingService = new ActivityProcessingService();

