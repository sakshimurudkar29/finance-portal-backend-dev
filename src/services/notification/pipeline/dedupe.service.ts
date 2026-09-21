import crypto from "crypto";
import { prisma } from "../../../lib/prisma";
import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";

export const DEFAULT_DEDUP_WINDOW_MS = 15_000; // 15 seconds deduplication window
export const DEFAULT_AGGREGATION_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours aggregation window

export interface DedupeCheckResult {
  isDuplicate: boolean;
  dedupKey: string;
  isAggregation: boolean;
  existingNotificationId?: string;
  aggregatedCount?: number;
}

export function computeDedupKey(
  organizationId: string,
  userId: string,
  aggregateId: string,
  eventType: string,
  windowMs = DEFAULT_DEDUP_WINDOW_MS
): string {
  const timeWindowBlock = Math.floor(Date.now() / windowMs);
  return crypto
    .createHash("sha256")
    .update(`${organizationId}:${userId}:${aggregateId}:${eventType}:${timeWindowBlock}`)
    .digest("hex");
}

/**
 * Dedupe Service:
 * Checks for duplicate notifications within the sliding window and handles aggregation for groupKey.
 */
export async function evaluateDeduplication(
  event: NotificationEventEnvelope,
  userId: string,
  aggregationWindowMs = DEFAULT_AGGREGATION_WINDOW_MS
): Promise<DedupeCheckResult> {
  const { organizationId, aggregateId, eventType, groupKey } = event;

  // 1. Compute or use explicit dedupKey
  const dedupKey =
    event.dedupKey ??
    computeDedupKey(organizationId, userId, aggregateId, eventType);

  // 2. High-Frequency Aggregation (e.g., chat conversations or repeated alerts)
  if (groupKey) {
    const aggregationWindowCutoff = new Date(Date.now() - aggregationWindowMs);
    const existingGrouped = await (prisma as any).notification.findFirst({
      where: {
        organizationId,
        userId,
        groupKey,
        read: false,
        archivedAt: null,
        dismissedAt: null,
        createdAt: { gte: aggregationWindowCutoff },
      },
      orderBy: { createdAt: "desc" },
    });

    if (existingGrouped) {
      const currentCount =
        typeof existingGrouped.metadata === "object" &&
        existingGrouped.metadata !== null &&
        "count" in (existingGrouped.metadata as any)
          ? Number((existingGrouped.metadata as any).count) || 1
          : 1;

      return {
        isDuplicate: false,
        dedupKey,
        isAggregation: true,
        existingNotificationId: existingGrouped.id,
        aggregatedCount: currentCount + 1,
      };
    }
  }

  // 3. Sliding Window Deduplication
  const recentDuplicate = await prisma.notification.findFirst({
    where: {
      organizationId,
      userId,
      dedupKey,
      createdAt: { gte: new Date(Date.now() - DEFAULT_DEDUP_WINDOW_MS) },
    },
  });

  if (recentDuplicate) {
    return {
      isDuplicate: true,
      dedupKey,
      isAggregation: false,
      existingNotificationId: recentDuplicate.id,
    };
  }

  return {
    isDuplicate: false,
    dedupKey,
    isAggregation: false,
  };
}
