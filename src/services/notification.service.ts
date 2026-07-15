import { prisma } from "../lib/prisma";
import { getIO } from "../lib/socket";

export interface CreateNotificationInput {
  organizationId: string;
  userId: string;
  title: string;
  message: string;
  type: "INFO" | "SUCCESS" | "WARNING" | "ERROR";
  entityType?: string;
  entityId?: string;
}

export async function createNotification(input: CreateNotificationInput) {
  const notification = await prisma.notification.create({
    data: {
      organizationId: input.organizationId,
      userId: input.userId,
      title: input.title,
      message: input.message,
      type: input.type,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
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