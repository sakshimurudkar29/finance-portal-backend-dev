import { randomUUID } from "crypto";
import { getIO } from "../lib/socket";
import { prisma } from "../lib/prisma";
import { notifyTaskAssigned } from "./notificationEvent.service";

export type TaskAssignmentEventType =
  | "TASK_ASSIGNED"
  | "TASK_REASSIGNED"
  | "TASK_UNASSIGNED";

export interface TaskAssignmentEventPayload {
  eventId: string;
  eventType: TaskAssignmentEventType;
  organizationId: string;
  taskId: string;
  taskTitle: string;
  previousAssigneeId: string | null;
  newAssigneeId: string | null;
  actorId: string;
  timestamp: string;
  metadata?: Record<string, any>;
}

export class TaskAssignmentEventService {
  /**
   * Determine the event type from previous and new assignee IDs.
   */
  public static resolveEventType(
    previousAssigneeId: string | null | undefined,
    newAssigneeId: string | null | undefined
  ): TaskAssignmentEventType | null {
    const prev = previousAssigneeId || null;
    const next = newAssigneeId || null;

    if (prev === next) {
      return null;
    }

    if (!prev && next) {
      return "TASK_ASSIGNED";
    }

    if (prev && next) {
      return "TASK_REASSIGNED";
    }

    if (prev && !next) {
      return "TASK_UNASSIGNED";
    }

    return null;
  }

  /**
   * Publish an assignment change event.
   * STRICT TIMING GUARANTEE:
   * Must be called ONLY after the database mutation has successfully committed.
   * Emits over Socket.IO and triggers in-app notification.
   */
  public static async publishAssignmentEvent(params: {
    organizationId: string;
    taskId: string;
    taskTitle: string;
    previousAssigneeId: string | null | undefined;
    newAssigneeId: string | null | undefined;
    actorId: string;
    metadata?: Record<string, any>;
  }): Promise<TaskAssignmentEventPayload | null> {
    const eventType = this.resolveEventType(
      params.previousAssigneeId,
      params.newAssigneeId
    );

    if (!eventType) {
      return null;
    }

    const eventPayload: TaskAssignmentEventPayload = {
      eventId: randomUUID(),
      eventType,
      organizationId: params.organizationId,
      taskId: params.taskId,
      taskTitle: params.taskTitle,
      previousAssigneeId: params.previousAssigneeId || null,
      newAssigneeId: params.newAssigneeId || null,
      actorId: params.actorId,
      timestamp: new Date().toISOString(),
      metadata: params.metadata,
    };

    // 1. Emit real-time Socket.IO events (org room and targeted user rooms)
    try {
      const io = getIO();
      // Broadcast to organization room
      io.to(`org:${params.organizationId}`).emit("task.assignment_changed", eventPayload);

      // Targeted broadcast to new assignee
      if (params.newAssigneeId) {
        io.to(`user:${params.newAssigneeId}`).emit("task.assignment_changed", eventPayload);
        io.to(`user:${params.newAssigneeId}`).emit("task.assigned", eventPayload);
      }

      // Targeted broadcast to previous assignee
      if (params.previousAssigneeId) {
        io.to(`user:${params.previousAssigneeId}`).emit("task.assignment_changed", eventPayload);
        io.to(`user:${params.previousAssigneeId}`).emit("task.unassigned", eventPayload);
      }
    } catch (err) {
      // Socket not initialized in test/standalone mode — safe to proceed
    }

    // 2. In-app notification for new assignee (if not self-assigned)
    if (params.newAssigneeId && params.newAssigneeId !== params.actorId) {
      try {
        await notifyTaskAssigned({
          organizationId: params.organizationId,
          userId: params.newAssigneeId,
          taskId: params.taskId,
          taskTitle: params.taskTitle,
          actor: { id: params.actorId },
          metadata: {
            eventType,
            previousAssigneeId: params.previousAssigneeId || null,
          },
        });
      } catch (err) {
        console.error("Failed to deliver in-app notification:", err);
      }
    }

    return eventPayload;
  }

  /**
   * Query recent assignment events for short-polling.
   * Reuses the existing persisted TaskActivity table.
   */
  public static async getRecentAssignmentEvents(params: {
    organizationId: string;
    since?: Date;
    userId?: string;
    limit?: number;
  }) {
    const limit = params.limit ?? 50;
    const sinceDate = params.since ?? new Date(Date.now() - 24 * 60 * 60 * 1000);

    const where: any = {
      type: { in: ["TASK_ASSIGNED", "TASK_UNASSIGNED"] },
      createdAt: { gte: sinceDate },
      task: {
        organizationId: params.organizationId,
      },
    };

    if (params.userId) {
      where.OR = [
        { newValue: params.userId },
        { oldValue: params.userId },
      ];
    }

    const activities = await prisma.taskActivity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        task: {
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            projectId: true,
          },
        },
        actor: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    return activities.map((act) => ({
      eventId: act.id,
      eventType: act.type as TaskAssignmentEventType,
      organizationId: params.organizationId,
      taskId: act.taskId,
      taskTitle: act.task.title,
      previousAssigneeId: act.oldValue || null,
      newAssigneeId: act.newValue || null,
      actorId: act.actorId || "SYSTEM",
      actorName: act.actor?.name || act.actor?.email || "System",
      timestamp: act.createdAt.toISOString(),
      metadata: act.metadata as Record<string, any> | undefined,
    }));
  }
}

