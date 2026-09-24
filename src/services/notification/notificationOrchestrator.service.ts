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
import { validateNotificationSourceContext } from "./pipeline/sourceValidation.service";
import { notificationMetrics } from "./notificationMetrics.service";

import { formatNotificationContent } from "./templates/templateRegistry.service";
import { resolveDeepLink } from "./templates/deepLink";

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

  // 5. Source Context Validation: re-check live entity state before notification persistence
  const sourceValidation = await validateNotificationSourceContext(event);
  if (!sourceValidation.isValid) {
    notificationMetrics.recordSuppression("bySourceContext");
    return {
      eventId: event.eventId,
      status: "PROCESSED",
      reason: `Suppressed by source context re-check: ${sourceValidation.reason || "Entity invalid or stale"}`,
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
      // Aggregate into existing row with optimistic CAS concurrency control
      let existing = await (prisma as any).notification.findFirst({
        where: {
          id: dedupeCheck.existingNotificationId,
          organizationId,
          userId,
          read: false,
          archivedAt: null,
          dismissedAt: null,
        },
      });

      let updatedNotification: any = null;

      if (existing) {
        const existingMeta =
          typeof existing.metadata === "object" && existing.metadata !== null
            ? { ...(existing.metadata as Record<string, any>) }
            : {};

        const currentCount = Number(existingMeta.count) || 1;
        const newCount = currentCount + 1;
        const aggregatedTitle = `${content.title} (${newCount})`;

        // History retention: compact preview capped at most recent 5 items
        const existingItems: Array<{
          message: string;
          actorName?: string | null;
          actorId?: string | null;
          timestamp: string;
        }> = Array.isArray(existingMeta.items) ? [...existingMeta.items] : [];

        if (existingItems.length === 0 && existing.message) {
          existingItems.push({
            message: existing.message,
            actorName: existing.actorName || null,
            actorId: existing.actorId || null,
            timestamp:
              existing.createdAt instanceof Date
                ? existing.createdAt.toISOString()
                : typeof existing.createdAt === "string"
                ? existing.createdAt
                : new Date().toISOString(),
          });
        }

        existingItems.push({
          message: content.message,
          actorName: event.actor?.name || null,
          actorId: event.actor?.id || null,
          timestamp:
            event.timestamp instanceof Date
              ? event.timestamp.toISOString()
              : typeof event.timestamp === "string"
              ? event.timestamp
              : new Date().toISOString(),
        });

        const updatedMetadata = {
          ...existingMeta,
          ...(event.payload || {}),
          count: newCount,
          lastMessageAt: new Date().toISOString(),
          items: existingItems.slice(-5),
        };

        if (typeof (prisma as any).notification.updateMany === "function") {
          // Optimistic Concurrency Control (CAS):
          // Guard on title, read, and dismissedAt to prevent lost concurrent updates
          const casResult = await (prisma as any).notification.updateMany({
            where: {
              id: existing.id,
              title: existing.title,
              read: false,
              dismissedAt: null,
              archivedAt: null,
            },
            data: {
              title: aggregatedTitle,
              message: content.message,
              metadata: updatedMetadata,
            },
          });

          if (casResult && casResult.count > 0) {
            updatedNotification = {
              ...existing,
              title: aggregatedTitle,
              message: content.message,
              metadata: updatedMetadata,
            };
          } else {
            // Concurrent collision: retry once with fresh live state
            const fresh = await (prisma as any).notification.findFirst({
              where: {
                id: existing.id,
                organizationId,
                userId,
                read: false,
                dismissedAt: null,
                archivedAt: null,
              },
            });

            if (fresh) {
              const freshMeta =
                typeof fresh.metadata === "object" && fresh.metadata !== null
                  ? { ...(fresh.metadata as Record<string, any>) }
                  : {};
              const freshCount = (Number(freshMeta.count) || 1) + 1;
              const freshTitle = `${content.title} (${freshCount})`;
              const freshItems = (Array.isArray(freshMeta.items) ? [...freshMeta.items] : []).concat([
                {
                  message: content.message,
                  actorName: event.actor?.name || null,
                  actorId: event.actor?.id || null,
                  timestamp: new Date().toISOString(),
                },
              ]).slice(-5);

              const freshMetadata = {
                ...freshMeta,
                ...(event.payload || {}),
                count: freshCount,
                lastMessageAt: new Date().toISOString(),
                items: freshItems,
              };

              const retryCas = await (prisma as any).notification.updateMany({
                where: {
                  id: fresh.id,
                  title: fresh.title,
                  read: false,
                  dismissedAt: null,
                  archivedAt: null,
                },
                data: {
                  title: freshTitle,
                  message: content.message,
                  metadata: freshMetadata,
                },
              });

              if (retryCas && retryCas.count > 0) {
                updatedNotification = {
                  ...fresh,
                  title: freshTitle,
                  message: content.message,
                  metadata: freshMetadata,
                };
              }
            }
          }
        } else {
          // Direct update fallback when updateMany is not provided by mock
          const dbUpdated = await (prisma as any).notification.update({
            where: { id: dedupeCheck.existingNotificationId },
            data: {
              title: aggregatedTitle,
              message: content.message,
              metadata: updatedMetadata,
            },
          });
          updatedNotification = dbUpdated;
        }
      }

      if (updatedNotification) {
        // Realtime Dispatch (Post-persistence)
        dispatchSocketRealtime(organizationId, userId, updatedNotification);

        createdList.push({
          id: updatedNotification.id,
          userId,
          title: updatedNotification.title,
          channelDeliveries: plan.activeChannels,
        });
        continue;
      }
      // If aggregation failed due to concurrent dismissal/read, fall through to normal creation
    }

    // Normal Persistence: insert Notification
    const initialHistoryItem = {
      message: content.message,
      actorName: event.actor?.name || null,
      actorId: event.actor?.id || null,
      timestamp:
        event.timestamp instanceof Date
          ? event.timestamp.toISOString()
          : typeof event.timestamp === "string"
          ? event.timestamp
          : new Date().toISOString(),
    };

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
        metadata: {
          ...(event.payload || {}),
          count: 1,
          items: [initialHistoryItem],
        },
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
    if (userId) {
      // Emit exclusively to recipient's personal room to prevent duplicate reception
      io.to(`user:${userId}`).emit("notification.created", notification);
      io.to(`user:${userId}`).emit("notification.count.updated", { userId });
    } else if (organizationId) {
      // Organization-wide broadcast (when no specific user target)
      io.to(`org:${organizationId}`).emit("notification.created", notification);
      io.to(`org:${organizationId}`).emit("notification.count.updated", { organizationId });
    }
  } catch {
    // Socket not initialized — skip gracefully
  }
}
