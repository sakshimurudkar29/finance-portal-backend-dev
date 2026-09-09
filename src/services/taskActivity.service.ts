import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { ListActivityQuery } from "../validators/task.validator";

export interface RecordActivityInput {
  taskId: string;
  actorId?: string | null;
  type: string;
  oldValue?: string | null;
  newValue?: string | null;
  metadata?: any;
}

export class TaskActivityService {
  /**
   * Record a single activity on a task.
   * Can accept an existing Prisma transaction client if part of a transaction.
   */
  public static async recordActivity(
    input: RecordActivityInput,
    tx?: any
  ): Promise<any> {
    try {
      const client = tx || prisma;
      return await client.taskActivity.create({
        data: {
          taskId: input.taskId,
          actorId: input.actorId || null,
          type: input.type,
          oldValue: input.oldValue !== undefined ? input.oldValue : null,
          newValue: input.newValue !== undefined ? input.newValue : null,
          metadata: input.metadata ?? undefined,
        },
      });
    } catch (err) {
      console.error("[TaskActivityService] Failed to record activity:", err);
      // Non-blocking in non-transactional contexts
      return null;
    }
  }

  /**
   * List activities for a task within the authenticated organization.
   */
  public static async listActivities(
    organizationId: string,
    taskId: string,
    query: ListActivityQuery = {}
  ) {
    // 1. Verify task belongs to organization
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const whereClause: any = { taskId };
    if (query.type) {
      whereClause.type = query.type;
    }

    const [activities, total] = await Promise.all([
      prisma.taskActivity.findMany({
        where: whereClause,
        include: {
          actor: {
            select: {
              id: true,
              name: true,
              email: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.taskActivity.count({ where: whereClause }),
    ]);

    const pages = Math.ceil(total / limit) || 1;

    return {
      success: true,
      data: activities,
      pagination: {
        page,
        limit,
        total,
        pages,
      },
    };
  }
}

