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

export async function createNotification(input: CreateNotificationInput) {
  const deepLink = resolveDeepLink(input.entityType, input.entityId, input.deepLink);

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