import { NotificationAggregateType, NotificationCategory, NotificationChannel, NotificationPriority } from "../contracts/notificationEvent.contract";

export interface NotificationRecord {
  id: string;
  organizationId: string;
  userId: string;
  title: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
  priority: NotificationPriority;
  entityType?: string | null;
  entityId?: string | null;
  deepLink?: string | null;
  metadata?: Record<string, any> | null;
  eventId?: string | null;
  category?: NotificationCategory | string | null;
  action?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  actorAvatar?: string | null;
  dedupKey?: string | null;
  groupKey?: string | null;
  read: boolean;
  readAt?: Date | null;
  snoozedUntil?: Date | null;
  dismissedAt?: Date | null;
  archivedAt?: Date | null;
  expiresAt?: Date | null;
  createdAt: Date;
}

export interface SnoozeNotificationInput {
  snoozedUntil: string;
}

export interface NotificationFeedQuery {
  read?: string;
  unreadOnly?: string;
  priority?: NotificationPriority;
  category?: NotificationCategory;
  cursor?: string;
  limit?: number;
  includeSnoozed?: string;
  includeDismissed?: string;
  includeArchived?: string;
}
