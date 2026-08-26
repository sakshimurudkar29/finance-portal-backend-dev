// src/lib/activityLogger.ts

export const buildActivity = ({
  organizationId,
  entityType,
  entityId,
  type,
  message,
  userId,
  metadata = {},
}: {
  organizationId: string;
  entityType: "LEAD" | "DEAL" | "CONTACT";
  entityId: string;
  type: string;
  message: string;
  userId?: string;
  metadata?: any;
}) => ({
  organizationId,
  entityType,
  entityId,
  type,
  message,
  createdById: userId,
  metadata,
});