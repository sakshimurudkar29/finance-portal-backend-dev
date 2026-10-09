import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { getIO } from "../lib/socket";

export type NotificationPriority = "normal" | "reminder" | "critical";

export interface CreateNotificationInput {
  organizationId: string;
  userId: string;
  title: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
  priority?: NotificationPriority;
  entityType?: string;
  entityId?: string;
  deepLink?: string;
  metadata?: Record<string, any>;

  // Event wrapper layer additions
  category?: string; // LEAD | DEAL | TASK | WHATSAPP | EMAIL | CALL | CALENDAR | PAYMENT | SYSTEM
  action?: string; // CREATED | UPDATED | ASSIGNED | RECEIVED | WON | LOST | REMINDER | FAILED
  actorId?: string;
  actorName?: string;
  actorAvatar?: string;
  dedupKey?: string; // explicit override; auto-computed below if omitted
  groupKey?: string; // e.g. chat_conv_9821, used by the aggregation engine
  bypassPreferences?: boolean;
}

async function isNotificationPreferenceEnabled(
  userId: string,
  organizationId: string,
  key: "notif.browser" | "notif.email" | "notif.whatsapp",
) {
  if (!prisma?.userSetting?.findUnique) {
    return true;
  }
  const setting = await prisma.userSetting.findUnique({
    where: { organizationId_userId_key: { organizationId, userId, key } },
    select: { value: true },
  });
  return setting?.value !== false;
}

function resolveNotificationPreferenceKey(input: CreateNotificationInput):
  | "notif.browser"
  | "notif.email"
  | "notif.whatsapp" {
  if (input.metadata?.requiresWhatsApp) {
    return "notif.whatsapp";
  }

  if (input.metadata?.channel === "EMAIL") {
    return "notif.email";
  }

  return "notif.browser";
}

// Standard deep-link paths per entity type. Used as a fallback when the
// caller doesn't pass an explicit deepLink, so every module gets consistent
// cross-module redirect behavior for free.
const ENTITY_DEEP_LINKS: Record<string, (entityId: string) => string> = {
  LEAD: (id) => `/crm/leads/${id}`,
  DEAL: (id) => `/crm/deals/${id}`,
  TASK: (id) => `/tasks/${id}`,
  MEETING: (id) => `/meetings/${id}`,
  CALL: (id) => `/calls/${id}`,
  EMAIL: (id) => `/communications/emails/${id}`,
  CONTACT: (id) => `/crm/contacts/${id}`,
  COMPANY: (id) => `/crm/companies/${id}`,
  INVOICE: (id) => `/finance/invoices/${id}`,
  PAYMENT: (id) => `/finance/payments/${id}`,
  PROJECT: (id) => `/projects/${id}`,
  DOCUMENT: (id) => `/documents/${id}`,
  CONVERSATION: (id) => `/inbox/conversations/${id}`,
};

function resolveDeepLink(entityType?: string, entityId?: string, explicitDeepLink?: string) {
  if (explicitDeepLink) return explicitDeepLink;
  if (!entityType || !entityId) return null;
  const builder = ENTITY_DEEP_LINKS[entityType.toUpperCase()];
  return builder ? builder(entityId) : null;
}

// 10-second dedup window: fast retries/webhook redeliveries within this
// block collapse to the same key and are skipped.
const DEDUP_WINDOW_MS = 10_000;

function computeDedupKey(userId: string, entityId: string, action: string): string {
  const timeWindowBlock = Math.floor(Date.now() / DEDUP_WINDOW_MS);
  return crypto
    .createHash("sha256")
    .update(`${userId}:${entityId}:${action}:${timeWindowBlock}`)
    .digest("hex");
}

export async function createNotification(input: CreateNotificationInput) {
  // Respect the user's notification preferences unless explicitly bypassed
  // (system/manual notifications created via POST /api/notifications set
  // bypassPreferences: true to always deliver regardless of settings).
  if (!input.bypassPreferences) {
    const preferenceKey = resolveNotificationPreferenceKey(input);
    const enabled = await isNotificationPreferenceEnabled(
      input.userId,
      input.organizationId,
      preferenceKey
    );
    if (!enabled) {
      return null;
    }
  }

  const deepLink = resolveDeepLink(input.entityType, input.entityId, input.deepLink);

  // ---------- Deduplication ----------
  if (typeof (prisma as any)?.notification?.create !== "function") {
    return {
      id: "mock_notif_" + Date.now(),
      ...input,
      createdAt: new Date(),
    } as any;
  }

  const dedupKey =
    input.dedupKey ??
    (input.action && input.entityId
      ? computeDedupKey(input.userId, input.entityId, input.action)
      : null);

  if (dedupKey && typeof (prisma as any)?.notification?.findFirst === "function") {
    const recentDuplicate = await prisma.notification.findFirst({
      where: {
        dedupKey,
        createdAt: { gte: new Date(Date.now() - DEDUP_WINDOW_MS) },
      },
    });
    if (recentDuplicate) {
      return recentDuplicate;
    }
  }

  // ---------- Grouping / Aggregation (Day 2) ----------
  // High-frequency events (WhatsApp / Email) reuse the same unread row
  if (input.groupKey && typeof (prisma as any)?.notification?.findFirst === "function") {
    const existing = await prisma.notification.findFirst({
      where: {
        userId: input.userId,
        organizationId: input.organizationId,
        groupKey: input.groupKey,
        read: false,
        archivedAt: null,
      },
      orderBy: { createdAt: "desc" },
    });

    if (existing) {
      const currentCount =
        typeof existing.metadata === "object" &&
          existing.metadata !== null &&
          "count" in (existing.metadata as any)
          ? Number((existing.metadata as any).count) || 1
          : 1;

      const newCount = currentCount + 1;

      // Smarter title based on category
      let newTitle = existing.title;
      let newMessage = input.message;

      if (input.category === "WHATSAPP") {
        const senderName = input.actorName || existing.actorName || "Someone";
        newTitle = `${senderName} sent ${newCount} new messages`;
        newMessage = input.message; // latest message preview
      } else if (input.category === "EMAIL") {
        newTitle = `${newCount} new emails`;
        newMessage = input.message;
      }

      const updated = await prisma.notification.update({
        where: { id: existing.id },
        data: {
          title: newTitle,
          message: newMessage,
          actorId: input.actorId ?? existing.actorId,
          actorName: input.actorName ?? existing.actorName,
          actorAvatar: input.actorAvatar ?? existing.actorAvatar,
          metadata: {
            ...(typeof existing.metadata === "object" && existing.metadata !== null
              ? (existing.metadata as object)
              : {}),
            count: newCount,
            lastMessageAt: new Date().toISOString(),
          },
        },
      });

      // Emit real-time update
      try {
        const io = getIO();
        if (input.userId) {
          io.to(`user:${input.userId}`).emit("notification.created", updated);
          io.to(`user:${input.userId}`).emit("notification.count.updated", { userId: input.userId });
        } else if (input.organizationId) {
          io.to(`org:${input.organizationId}`).emit("notification.created", updated);
          io.to(`org:${input.organizationId}`).emit("notification.count.updated", { organizationId: input.organizationId });
        }
      } catch (err) {
        // Socket not initialized — skip
      }

      return updated;
    }
  }

  // ---------- Normal create ----------
  const notification = await prisma.notification.create({
    data: {
      organizationId: input.organizationId,
      userId: input.userId,
      title: input.title,
      message: input.message,
      type: input.type,
      priority: input.priority ?? "normal",
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      deepLink,
      metadata: input.metadata
        ? { ...input.metadata, count: 1 }
        : { count: 1 },
      category: input.category ?? null,
      action: input.action ?? null,
      actorId: input.actorId ?? null,
      actorName: input.actorName ?? null,
      actorAvatar: input.actorAvatar ?? null,
      dedupKey: dedupKey ?? null,
      groupKey: input.groupKey ?? null,
    },
  });

  // Emit real-time notification via socket
  try {
    const io = getIO();
    if (input.userId) {
      io.to(`user:${input.userId}`).emit("notification.created", notification);
      io.to(`user:${input.userId}`).emit("notification.count.updated", { userId: input.userId });
    } else if (input.organizationId) {
      io.to(`org:${input.organizationId}`).emit("notification.created", notification);
      io.to(`org:${input.organizationId}`).emit("notification.count.updated", { organizationId: input.organizationId });
    }
  } catch (err) {
    // Socket not initialized — skip silently
  }

  return notification;
}