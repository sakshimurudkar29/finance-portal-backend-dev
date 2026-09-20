import {
  NotificationEventEnvelope,
  NotificationPriority,
} from "../../../contracts/notificationEvent.contract";

export interface PriorityResolution {
  priority: NotificationPriority;
  requiresSound: boolean;
  bypassQuietHours: boolean;
}

const CRITICAL_EVENT_TYPES = new Set([
  "PAYMENT.FAILED",
  "SYSTEM.ALERT",
  "LEAD.SLA_BREACHED",
  "TASK.OVERDUE",
]);

const HIGH_EVENT_TYPES = new Set([
  "DEAL.WON",
  "LEAD.CONVERTED",
  "INVOICE.OVERDUE",
]);

const LOW_EVENT_TYPES = new Set([
  "SYSTEM.ANNOUNCEMENT",
]);

/**
 * Priority Service:
 * Determines the urgency level of an event and whether it bypasses quiet hours or plays sounds.
 */
export function resolvePriority(
  event: NotificationEventEnvelope,
  rulePriorityOverride?: NotificationPriority
): PriorityResolution {
  // 1. Highest priority is rule override
  if (rulePriorityOverride) {
    return buildResolution(rulePriorityOverride);
  }

  // 2. Next is explicit priority in the event envelope
  if (event.priority) {
    return buildResolution(event.priority);
  }

  // 3. Fallback: Determine based on eventType catalog
  if (CRITICAL_EVENT_TYPES.has(event.eventType)) {
    return buildResolution("critical");
  }

  if (HIGH_EVENT_TYPES.has(event.eventType)) {
    return buildResolution("high");
  }

  if (LOW_EVENT_TYPES.has(event.eventType)) {
    return buildResolution("low");
  }

  return buildResolution("normal");
}

function buildResolution(priority: NotificationPriority): PriorityResolution {
  return {
    priority,
    requiresSound: priority === "high" || priority === "critical",
    bypassQuietHours: priority === "critical",
  };
}
