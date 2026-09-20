import { prisma } from "../../lib/prisma";
import { getIO } from "../../lib/socket";
import {
  NotificationEventEnvelope,
  OrchestratorResult,
} from "../../contracts/notificationEvent.contract";
import { resolveRecipients } from "./pipeline/recipient.service";
import { evaluateRules } from "./pipeline/rule.service";
import { resolvePriority } from "./pipeline/priority.service";
import { evaluatePreferences } from "./pipeline/preference.service";
import { evaluateDeduplication } from "./pipeline/dedupe.service";
import { notificationMetrics } from "./notificationMetrics.service";

/**
 * Standard deep-link mapping for cross-module frontend redirect
 */
const ENTITY_DEEP_LINKS: Record<string, (entityId: string) => string> = {
  LEAD: (id) => `/crm/leads/${id}`,
  DEAL: (id) => `/crm/deals/${id}`,
  TASK: (id) => `/tasks/${id}`,
  MEETING: (id) => `/meetings/${id}`,
  CALL: (id) => `/calls/${id}`,
  EMAIL: (id) => `/communications/emails/${id}`,
  WHATSAPP: (id) => `/inbox/conversations/${id}`,
  INVOICE: (id) => `/finance/invoices/${id}`,
  PAYMENT: (id) => `/finance/payments/${id}`,
  PROJECT: (id) => `/projects/${id}`,
  SYSTEM: () => `/settings`,
};

function resolveDeepLink(aggregateType: string, aggregateId: string, explicitLink?: string): string | null {
  if (explicitLink) return explicitLink;
  const builder = ENTITY_DEEP_LINKS[aggregateType.toUpperCase()];
  return builder ? builder(aggregateId) : null;
}

function formatNotificationContent(event: NotificationEventEnvelope): {
  title: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
} {
  const { eventType, actor, payload, aggregateType } = event;
  const actorName = actor?.name || "Someone";

  switch (eventType) {
    case "LEAD.CREATED":
      return {
        title: "New lead created",
        message: `${payload?.leadName || "A lead"} was created`,
        type: "INFO",
      };
    case "LEAD.ASSIGNED":
      return {
        title: "Lead assigned to you",
        message: `${actorName} assigned you lead: ${payload?.leadName || "New lead"}`,
        type: "INFO",
      };
    case "LEAD.CONVERTED":
      return {
        title: "Lead converted",
        message: `Lead ${payload?.leadName || ""} was successfully converted`,
        type: "SUCCESS",
      };
    case "DEAL.WON":
      return {
        title: "Deal Won!",
        message: `Deal ${payload?.dealName || ""} won for $${payload?.amount || 0}`,
        type: "SUCCESS",
      };
    case "TASK.ASSIGNED":
      return {
        title: "New task assigned",
        message: `${actorName} assigned you task: ${payload?.taskTitle || "Untitled"}`,
        type: "INFO",
      };
    case "TASK.OVERDUE":
      return {
        title: "Task is overdue",
        message: `Task ${payload?.taskTitle || ""} has passed its due date`,
        type: "WARNING",
      };
    case "PAYMENT.RECEIVED":
      return {
        title: "Payment received",
        message: `Payment of $${payload?.amount || 0} received`,
        type: "SUCCESS",
      };
    case "PAYMENT.FAILED":
      return {
        title: "Payment failed",
        message: `Payment attempt failed for invoice: ${payload?.invoiceNumber || ""}`,
        type: "ERROR",
      };
    case "COMMUNICATION.WHATSAPP_RECEIVED":
      return {
        title: `WhatsApp message from ${actorName}`,
        message: payload?.messagePreview || "New message received",
        type: "INFO",
      };
    default:
      return {
        title: payload?.title || `Update on ${aggregateType}`,
        message: payload?.message || `A new event (${eventType}) occurred.`,
        type: (payload?.type as any) || "INFO",
      };
  }
}

/**
 * The Central Notification Decision Engine Orchestrator
 * Pipeline: validate -> persist event -> rules -> recipients -> policy -> priority -> dedupe -> persist -> dispatch
 */
export async function runNotificationOrchestrator(
  event: NotificationEventEnvelope
): Promise<OrchestratorResult> {
  const { organizationId, aggregateType, aggregateId } = event;

  // 1. Resolve candidate recipients (tenant-isolated)
  const candidateRecipients = await resolveRecipients(event);
  if (candidateRecipients.length === 0) {
    notificationMetrics.recordSuppression("noRecipients");
    return {
      eventId: event.eventId,
      status: "PROCESSED",
      reason: "No candidate recipients resolved for event",
      recipientCount: 0,
      notificationsCreated: [],
    };
  }

  // 2. Evaluate workspace rules & self-action suppression
  const ruleResult = await evaluateRules(event, candidateRecipients);
  if (ruleResult.allowedRecipients.length === 0) {
    notificationMetrics.recordSuppression("byRule");
    return {
      eventId: event.eventId,
      status: "SUPPRESSED_BY_RULE",
      reason: "All recipients were suppressed by workspace rules or self-action policies",
      recipientCount: 0,
      notificationsCreated: [],
    };
  }

  // 3. Resolve Priority
  const priorityInfo = resolvePriority(event, ruleResult.priorityOverride);

  // 4. Evaluate User Preferences, Channels & Quiet Hours
  const deliveryPlans = await evaluatePreferences(
    event,
    ruleResult.allowedRecipients,
    priorityInfo,
    ruleResult.channelOverrides
  );

  const eligiblePlans = deliveryPlans.filter((p) => !p.suppressed && p.activeChannels.length > 0);
  if (eligiblePlans.length === 0) {
    notificationMetrics.recordSuppression("byPreferenceOrQuietHours");
    return {
      eventId: event.eventId,
      status: "PROCESSED",
      reason: "All recipients suppressed by user channel preferences or quiet hours",
      recipientCount: 0,
      notificationsCreated: [],
    };
  }

  // Content formatting
  const content = formatNotificationContent(event);
  const deepLink = resolveDeepLink(aggregateType, aggregateId, event.deepLink);

  const createdList: Array<{
    id: string;
    userId: string;
    title: string;
    channelDeliveries: string[];
  }> = [];

  // 5. Deduplicate, Persist Notification & Create Deliveries
  for (const plan of eligiblePlans) {
    const userId = plan.recipient.userId;

    const dedupeCheck = await evaluateDeduplication(event, userId);

    if (dedupeCheck.isDuplicate) {
      // Skipped duplicate within sliding window
      notificationMetrics.recordSuppression("byDedupe");
      continue;
    }

    if (dedupeCheck.isAggregation && dedupeCheck.existingNotificationId) {
      // Aggregate into existing row
      const newCount = dedupeCheck.aggregatedCount || 1;
      const aggregatedTitle = `${content.title} (${newCount})`;

      const updated = await (prisma as any).notification.update({
        where: { id: dedupeCheck.existingNotificationId },
        data: {
          title: aggregatedTitle,
          message: content.message,
          metadata: {
            ...(event.payload || {}),
            count: newCount,
            lastMessageAt: new Date().toISOString(),
          },
        },
      });

      // Realtime Dispatch (Post-persistence)
      dispatchSocketRealtime(organizationId, userId, updated);

      createdList.push({
        id: updated.id,
        userId,
        title: updated.title,
        channelDeliveries: plan.activeChannels,
      });
      continue;
    }

    // Normal Persistence: insert Notification
    const notification = await (prisma as any).notification.create({
      data: {
        organizationId,
        userId,
        title: content.title,
        message: content.message,
        type: content.type,
        priority: priorityInfo.priority,
        entityType: aggregateType,
        entityId: aggregateId,
        deepLink,
        metadata: { ...(event.payload || {}), count: 1 },
        category: aggregateType,
        action: event.eventType,
        actorId: event.actor?.id || null,
        actorName: event.actor?.name || null,
        actorAvatar: event.actor?.avatar || null,
        dedupKey: dedupeCheck.dedupKey,
        groupKey: event.groupKey || null,
        snoozedUntil: null,
        dismissedAt: null,
      },
    });

    // Record Delivery entries in notification_deliveries
    for (const channel of plan.activeChannels) {
      notificationMetrics.recordChannelDelivery(channel as any);
      try {
        await (prisma as any).notificationDelivery.create({
          data: {
            notificationId: notification.id,
            channel,
            status: channel === "IN_APP" ? "DELIVERED" : "PENDING",
            sentAt: channel === "IN_APP" ? new Date() : null,
          },
        });
      } catch {
        // If delivery table not migrated, skip gracefully
      }
    }

    // Realtime Dispatch (Post-persistence) only if IN_APP channel active
    if (plan.activeChannels.includes("IN_APP")) {
      dispatchSocketRealtime(organizationId, userId, notification);
    }

    createdList.push({
      id: notification.id,
      userId,
      title: notification.title,
      channelDeliveries: plan.activeChannels,
    });
  }

  return {
    eventId: event.eventId,
    status: "PROCESSED",
    recipientCount: createdList.length,
    notificationsCreated: createdList,
  };
}

/**
 * Dispatches Socket.IO real-time event to authorized rooms
 * Ensures events are ONLY fired after database persistence
 */
function dispatchSocketRealtime(organizationId: string, userId: string, notification: any) {
  try {
    const io = getIO();
    notificationMetrics.recordRealtimeDispatch();
    // Emit to recipient's personal room & organization room
    io.to(`user:${userId}`).emit("notification.created", notification);
    io.to(`org:${organizationId}`).emit("notification.created", notification);
    io.to(`user:${userId}`).emit("notification.count.updated", { userId });
    io.to(`org:${organizationId}`).emit("notification.count.updated", { userId });
  } catch {
    // Socket not initialized — skip gracefully
  }
}
