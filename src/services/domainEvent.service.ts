import { randomUUID } from "crypto";
import { EventEmitter } from "events";
import { logger } from "../shared/logger";
import {
  DomainEvent,
  DomainEventPayloadMap,
  DomainEventSchema,
  DomainEventType,
} from "../contracts/domainEvent.contract";

/**
 * Input type for publishing a domain event.
 * Allows callers to omit `eventId` and `timestamp`, which are generated automatically if not provided.
 * Modeled as a distributed discriminated union over DomainEventPayloadMap, enforcing compile-time
 * type checking between eventType, entityType, and domain-specific attributes.
 */
export type PublishDomainEventInput<T extends DomainEventType = DomainEventType> =
  T extends DomainEventType
    ? Omit<DomainEventPayloadMap[T], "eventId" | "timestamp"> & {
        eventId?: string;
        timestamp?: string;
      }
    : never;

/**
 * In-memory handler signature for domain event subscriptions.
 */
export type DomainEventHandler<T extends DomainEventType = DomainEventType> = (
  event: DomainEventPayloadMap[T]
) => Promise<void> | void;

/**
 * DomainEventService
 *
 * Lightweight, typed domain event publisher for Zyoris lifecycle events.
 * Validates payloads against DomainEventSchema, generates eventId/timestamp
 * when omitted, logs structured payloads for observability, and dispatches in-memory.
 */
export class DomainEventService {
  private static readonly emitter = (() => {
    const em = new EventEmitter();
    em.setMaxListeners(100);
    return em;
  })();

  /**
   * Validates an event payload against the DomainEventSchema contract.
   * Throws a ZodError if validation fails.
   */
  public static validate(input: unknown): DomainEvent {
    return DomainEventSchema.parse(input);
  }

  /**
   * Publishes a typed domain event.
   *
   * - Generates `eventId` via randomUUID() when omitted.
   * - Uses ISO timestamp when omitted.
   * - Preserves organizationId, entityId, entityType, actorId, and metadata.
   * - Validates the payload at runtime against DomainEventSchema.
   * - Logs the event with structured attributes for development and debugging.
   * - Dispatches to in-memory listeners asynchronously without throwing listener errors.
   */
  public static async publish<T extends DomainEventType = DomainEventType>(
    eventInput: PublishDomainEventInput<T>
  ): Promise<DomainEventPayloadMap[T]> {
    const eventId =
      eventInput.eventId && eventInput.eventId.trim().length > 0
        ? eventInput.eventId
        : randomUUID();

    const timestamp =
      eventInput.timestamp && eventInput.timestamp.trim().length > 0
        ? eventInput.timestamp
        : new Date().toISOString();

    const candidateEvent = {
      ...eventInput,
      eventId,
      timestamp,
    };

    // Validate payload against schema contract
    const validatedEvent = DomainEventSchema.parse(
      candidateEvent
    ) as DomainEventPayloadMap[T];

    // Structured logging for development and debugging
    logger.info(
      {
        domainEvent: {
          eventId: validatedEvent.eventId,
          eventType: validatedEvent.eventType,
          entityType: validatedEvent.entityType,
          entityId: validatedEvent.entityId,
          organizationId: validatedEvent.organizationId,
          actorId: validatedEvent.actorId ?? null,
          timestamp: validatedEvent.timestamp,
        },
      },
      `[DomainEvent] ${validatedEvent.eventType} on ${validatedEvent.entityType} (${validatedEvent.entityId})`
    );

    logger.debug(
      { domainEvent: validatedEvent },
      `[DomainEvent] Detailed payload for ${validatedEvent.eventId}`
    );

    // In-memory dispatch to registered subscribers (non-blocking)
    try {
      this.emitter.emit(validatedEvent.eventType, validatedEvent);
      this.emitter.emit("*", validatedEvent);
    } catch (dispatchError) {
      logger.error(
        {
          err: dispatchError,
          eventId: validatedEvent.eventId,
          eventType: validatedEvent.eventType,
        },
        `[DomainEvent] Failed to dispatch event to in-memory subscribers`
      );
    }

    return validatedEvent;
  }

  /**
   * Subscribes an in-memory handler to a specific domain event type.
   * Returns an unsubscribe function.
   */
  public static subscribe<T extends DomainEventType>(
    eventType: T,
    handler: (event: DomainEventPayloadMap[T]) => Promise<void> | void
  ): () => void {
    const wrappedHandler = async (event: DomainEventPayloadMap[T]) => {
      try {
        await handler(event);
      } catch (err) {
        logger.error(
          { err, eventType, eventId: event.eventId },
          `[DomainEvent] Error in subscriber for ${eventType}`
        );
      }
    };

    this.emitter.on(eventType, wrappedHandler);
    return () => {
      this.emitter.off(eventType, wrappedHandler);
    };
  }

  /**
   * Subscribes an in-memory handler to all domain events.
   * Returns an unsubscribe function.
   */
  public static subscribeAll(
    handler: (event: DomainEvent) => Promise<void> | void
  ): () => void {
    const wrappedHandler = async (event: DomainEvent) => {
      try {
        await handler(event);
      } catch (err) {
        logger.error(
          { err, eventType: event.eventType, eventId: event.eventId },
          `[DomainEvent] Error in global event subscriber for ${event.eventType}`
        );
      }
    };

    this.emitter.on("*", wrappedHandler);
    return () => {
      this.emitter.off("*", wrappedHandler);
    };
  }

  /**
   * Clears all in-memory subscribers (useful for test teardown).
   */
  public static removeAllSubscribers(): void {
    this.emitter.removeAllListeners();
  }
}
