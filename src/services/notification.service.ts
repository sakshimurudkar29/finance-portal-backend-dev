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
  const deepLink = resolveDeepLink(input.entityType, input.entityId, input.deepLink);

  // Only auto-compute a dedup key when we have enough identity to make one
  // meaningful (category/action-based events). Ad-hoc/manual notifications
  // without an entityId+action just skip dedup entirely.
  const dedupKey =
    input.dedupKey ??
    (input.action && input.entityId ? computeDedupKey(input.userId, input.entityId, input.action) : null);

  if (dedupKey) {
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
      metadata: input.metadata ?? undefined,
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
    io.to(`org:${input.organizationId}`).emit("notification:new", notification);
  } catch (err) {
    // Socket not initialized — skip silently
  }

  return notification;
}
