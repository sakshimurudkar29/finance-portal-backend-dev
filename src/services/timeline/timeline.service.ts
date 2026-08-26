import { PrismaClient } from "@prisma/client";
import { CreateTimelineEventDTO } from "../../validators/timeline.validator";
import { AppError, ErrorCode } from "../../shared/error";

const prisma = new PrismaClient();

export class TimelineService {
  async createEvent(
    organizationId: string,
    data: CreateTimelineEventDTO
  ) {
    // Basic provenance validation for external events
    if (data.source !== "INTERNAL" && !data.provenance) {
      throw new Error("Provenance is required for external events");
    }

    const timestamp = data.timestamp ?? new Date();
    const sourceEventId = data.sourceEventId ?? data.externalId ?? `${data.customerId}:${data.eventType}:${timestamp.toISOString()}`;
    const idempotencyKey = data.idempotencyKey ?? `${organizationId}:manual:${sourceEventId}:${data.eventType}`;

    return await prisma.customerTimelineEvent.create({
      data: {
        organizationId,
        ...data,
        sourceEventId,
        idempotencyKey,
        timestamp,
      },
    });
  }

  async getEvents(
    organizationId: string,
    customerId: string,
    options: {
      cursor?: string;
      limit?: number;
      types?: string[];
      from?: Date;
      to?: Date;
    }
  ) {
    const limit = options.limit || 20;
    const where: any = {
      organizationId,
      customerId,
      ...(options.types && { eventType: { in: options.types } }),
      ...((options.from || options.to) && {
        timestamp: {
          ...(options.from && { gte: options.from }),
          ...(options.to && { lte: options.to }),
        },
      }),
    };

    let cursorFilter = {};
    if (options.cursor) {
      const lastEvent = await prisma.customerTimelineEvent.findUnique({
        where: { id: options.cursor },
      });

      if (!lastEvent || lastEvent.organizationId !== organizationId || lastEvent.customerId !== customerId) {
        throw new AppError(ErrorCode.BAD_REQUEST, "Invalid or inaccessible cursor", 400);
      }

      cursorFilter = {
        OR: [
          { timestamp: { lt: lastEvent.timestamp } },
          { timestamp: lastEvent.timestamp, id: { lt: lastEvent.id } },
        ],
      };
    }

    const events = await prisma.customerTimelineEvent.findMany({
      where: { ...where, ...cursorFilter },
      orderBy: [{ timestamp: "desc" }, { id: "desc" }],
      take: limit + 1,
    });

    const hasNext = events.length > limit;
    const items = hasNext ? events.slice(0, limit) : events;

    return {
      events: items,
      nextCursor: hasNext ? items[items.length - 1].id : null,
    };
  }
}
