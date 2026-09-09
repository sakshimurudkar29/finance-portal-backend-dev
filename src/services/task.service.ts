import { prisma } from "../lib/prisma";
import { TaskPriority, TaskStatus, AutomationTrigger } from "@prisma/client";
import { runAutomation } from "./automation.service";
import { notifyTaskAssigned } from "./notificationEvent.service";
import { AppError } from "../shared/error";
import { TaskActivityService } from "./taskActivity.service";
import {
  CreateTaskInput,
  ListTasksQuery,
  UpdateTaskInput,
  BulkUpdateTasksInput,
  CreateCommentInput,
  UpdateCommentInput,
  ListCommentsQuery,
  CreateSubtaskInput,
  UpdateSubtaskInput,
  ListSubtasksQuery,
  CreateDependencyInput,
  ListActivityQuery,
} from "../validators/task.validator";

export interface BulkTaskResultItem {
  taskId: string;
  success: boolean;
  error?: string;
}

export interface BulkUpdateResponseDTO {
  success: boolean;
  totalRequested: number;
  totalUpdated: number;
  totalFailed: number;
  results: BulkTaskResultItem[];
}

export class TaskService {
  /**
   * Validate workspace context if provided by client (header or payload).
   */
  public static validateWorkspaceContext(
    organizationId: string,
    workspaceId?: string | null
  ): void {
    if (!workspaceId) return;
    // In multi-tenant architecture, workspaceId matches organizationId
    if (workspaceId !== organizationId) {
      throw AppError.forbidden(
        "Workspace context does not match the authenticated organization"
      );
    }
  }

  /**
   * Validate that related records (assignee, lead, deal, project, parentTask) belong to the same organization.
   */
  public static async validateTaskRelations(
    organizationId: string,
    relations: {
      assignedToId?: string | null;
      leadId?: string | null;
      dealId?: string | null;
      projectId?: string | null;
      parentTaskId?: string | null;
    }
  ): Promise<void> {
    const checks = await Promise.all([
      relations.assignedToId
        ? prisma.user.findFirst({
            where: { id: relations.assignedToId, organizationId },
            select: { id: true },
          })
        : null,
      relations.leadId
        ? prisma.lead.findFirst({
            where: { id: relations.leadId, organizationId },
            select: { id: true },
          })
        : null,
      relations.dealId
        ? prisma.deal.findFirst({
            where: { id: relations.dealId, organizationId },
            select: { id: true },
          })
        : null,
      relations.projectId
        ? prisma.project.findFirst({
            where: { id: relations.projectId, organizationId },
            select: { id: true },
          })
        : null,
      relations.parentTaskId
        ? prisma.task.findFirst({
            where: { id: relations.parentTaskId, organizationId },
            select: { id: true },
          })
        : null,
    ]);

    const [assignee, lead, deal, project, parentTask] = checks;
    if (relations.assignedToId && !assignee) {
      throw AppError.badRequest("Invalid assignee for this organization");
    }
    if (relations.leadId && !lead) {
      throw AppError.badRequest("Invalid lead for this organization");
    }
    if (relations.dealId && !deal) {
      throw AppError.badRequest("Invalid deal for this organization");
    }
    if (relations.projectId && !project) {
      throw AppError.badRequest("Invalid project for this organization");
    }
    if (relations.parentTaskId && !parentTask) {
      throw AppError.badRequest("Invalid parent task for this organization");
    }
  }

  /**
   * Create a new task scoped to the organization.
   */
  public static async createTask(
    organizationId: string,
    input: CreateTaskInput,
    userId: string,
    workspaceContext?: string | null
  ) {
    this.validateWorkspaceContext(organizationId, input.workspaceId || workspaceContext);
    await this.validateTaskRelations(organizationId, input);

    const task = await prisma.task.create({
      data: {
        organizationId,
        title: input.title,
        description: input.description ?? null,
        assignedToId: input.assignedToId ?? null,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        priority: input.priority ?? TaskPriority.MEDIUM,
        status: input.status ?? TaskStatus.TODO,
        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        projectId: input.projectId ?? null,
        parentTaskId: input.parentTaskId ?? null,
      },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    // Add reminder if provided
    if (input.reminderMinutes && input.reminderType) {
      await prisma.taskReminder.create({
        data: {
          taskId: task.id,
          minutesBefore: input.reminderMinutes,
          reminderType: input.reminderType,
        },
      });
    }

    // Add dependencies if provided
    if (input.dependsOnIds && input.dependsOnIds.length > 0) {
      await prisma.taskDependency.createMany({
        data: input.dependsOnIds.map((depId) => ({
          dependentId: task.id,
          dependencyId: depId,
        })),
        skipDuplicates: true,
      });
    }

    // Record TASK_CREATED activity
    await TaskActivityService.recordActivity({
      taskId: task.id,
      actorId: userId,
      type: "TASK_CREATED",
      newValue: task.title,
    });

    // Record TASK_ASSIGNED if assigned at creation
    if (input.assignedToId) {
      await TaskActivityService.recordActivity({
        taskId: task.id,
        actorId: userId,
        type: "TASK_ASSIGNED",
        newValue: input.assignedToId,
      });
    }

    // Record SUBTASK_CREATED on parent task if applicable
    if (input.parentTaskId) {
      await TaskActivityService.recordActivity({
        taskId: input.parentTaskId,
        actorId: userId,
        type: "SUBTASK_CREATED",
        newValue: task.title,
        metadata: { subtaskId: task.id, title: task.title },
      });
    }

    const taskWithRelations = await prisma.task.findFirst({
      where: { id: task.id },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        parentTask: { select: { id: true, title: true, status: true } },
        subtasks: { select: { id: true, title: true, status: true, priority: true } },
        reminders: true,
        dependsOn: {
          include: {
            dependency: { select: { id: true, title: true, status: true } },
          },
        },
      },
    });

    // Notify assignee about the new task
    if (input.assignedToId && input.assignedToId !== userId) {
      try {
        await notifyTaskAssigned({
          userId: input.assignedToId,
          organizationId,
          taskId: task.id,
          taskTitle: task.title,
          actor: { id: userId },
        });
      } catch (err) {
        console.error("Failed to send task assignment notification:", err);
      }
    }

    return taskWithRelations;
  }

  /**
   * List all tasks accessible to the authenticated organization.
   */
  public static async listTasks(
    organizationId: string,
    query: ListTasksQuery,
    _userId?: string,
    workspaceContext?: string | null
  ) {
    this.validateWorkspaceContext(organizationId, query.workspaceId || workspaceContext);

    return prisma.task.findMany({
      where: {
        organizationId,
        ...(query.assignedToId && { assignedToId: query.assignedToId }),
        ...(query.status && { status: query.status }),
        ...(query.priority && { priority: query.priority }),
        ...(query.leadId && { leadId: query.leadId }),
        ...(query.dealId && { dealId: query.dealId }),
        ...(query.projectId && { projectId: query.projectId }),
        ...(query.parentTaskId && { parentTaskId: query.parentTaskId }),
        ...(query.dueDate && {
          dueDate: { gte: new Date(query.dueDate) },
        }),
        ...(query.search && {
          OR: [
            { title: { contains: query.search, mode: "insensitive" } },
            { description: { contains: query.search, mode: "insensitive" } },
          ],
        }),
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        parentTask: { select: { id: true, title: true, status: true } },
        subtasks: { select: { id: true, title: true, status: true, priority: true } },
        reminders: true,
        dependsOn: {
          include: {
            dependency: { select: { id: true, title: true, status: true } },
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });
  }

  /**
   * Get single task by ID scoped to the organization.
   */
  public static async getTaskById(
    organizationId: string,
    taskId: string,
    workspaceContext?: string | null
  ) {
    this.validateWorkspaceContext(organizationId, workspaceContext);

    const task = await prisma.task.findFirst({
      where: {
        id: taskId,
        organizationId,
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        parentTask: { select: { id: true, title: true, status: true } },
        subtasks: { select: { id: true, title: true, status: true, priority: true } },
        comments: {
          include: {
            author: { select: { id: true, name: true, email: true, avatarUrl: true } },
          },
          orderBy: { createdAt: "desc" },
        },
        reminders: true,
        dependsOn: {
          include: {
            dependency: { select: { id: true, title: true, status: true } },
          },
        },
      },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    return task;
  }

  /**
   * Update single task scoped to the organization.
   */
  public static async updateTask(
    organizationId: string,
    taskId: string,
    input: UpdateTaskInput,
    userId: string,
    workspaceContext?: string | null
  ) {
    this.validateWorkspaceContext(organizationId, input.workspaceId || workspaceContext);

    const existingTask = await prisma.task.findFirst({
      where: {
        id: taskId,
        organizationId,
      },
    });

    if (!existingTask) {
      throw AppError.notFound("Task not found");
    }

    // Prevent a task from becoming its own parent
    if (input.parentTaskId && input.parentTaskId === taskId) {
      throw AppError.badRequest("A task cannot be its own parent");
    }

    await this.validateTaskRelations(organizationId, input);

    const { reminderMinutes, reminderType, dependsOnIds, workspaceId, ...taskData } = input;

    const task = await prisma.task.update({
      where: { id: existingTask.id },
      data: {
        ...taskData,
        dueDate: taskData.dueDate !== undefined ? (taskData.dueDate ? new Date(taskData.dueDate) : null) : undefined,
      },
      include: {
        assignedTo: true,
      },
    });

    // Record Activity Events on State Changes
    if (input.status && input.status !== existingTask.status) {
      await TaskActivityService.recordActivity({
        taskId: task.id,
        actorId: userId,
        type: "STATUS_CHANGED",
        oldValue: existingTask.status,
        newValue: input.status,
      });
    }

    if (input.priority && input.priority !== existingTask.priority) {
      await TaskActivityService.recordActivity({
        taskId: task.id,
        actorId: userId,
        type: "PRIORITY_CHANGED",
        oldValue: existingTask.priority,
        newValue: input.priority,
      });
    }

    if (input.dueDate !== undefined) {
      const oldDueStr = existingTask.dueDate ? existingTask.dueDate.toISOString() : null;
      const newDueStr = input.dueDate ? new Date(input.dueDate).toISOString() : null;
      if (oldDueStr !== newDueStr) {
        await TaskActivityService.recordActivity({
          taskId: task.id,
          actorId: userId,
          type: "DUE_DATE_CHANGED",
          oldValue: oldDueStr,
          newValue: newDueStr,
        });
      }
    }

    if (input.assignedToId !== undefined && input.assignedToId !== existingTask.assignedToId) {
      if (existingTask.assignedToId && !input.assignedToId) {
        await TaskActivityService.recordActivity({
          taskId: task.id,
          actorId: userId,
          type: "TASK_UNASSIGNED",
          oldValue: existingTask.assignedToId,
        });
      } else if (input.assignedToId) {
        await TaskActivityService.recordActivity({
          taskId: task.id,
          actorId: userId,
          type: "TASK_ASSIGNED",
          oldValue: existingTask.assignedToId || null,
          newValue: input.assignedToId,
        });
      }
    }

    if (input.parentTaskId !== undefined && input.parentTaskId !== existingTask.parentTaskId) {
      await TaskActivityService.recordActivity({
        taskId: task.id,
        actorId: userId,
        type: "SUBTASK_UPDATED",
        oldValue: existingTask.parentTaskId || null,
        newValue: input.parentTaskId || null,
      });
    }

    // Update reminder if provided
    if (reminderMinutes && reminderType) {
      await prisma.taskReminder.deleteMany({ where: { taskId: task.id } });
      await prisma.taskReminder.create({
        data: {
          taskId: task.id,
          minutesBefore: reminderMinutes,
          reminderType,
        },
      });
    }

    // Update dependencies if provided
    if (dependsOnIds && dependsOnIds.length > 0) {
      await prisma.taskDependency.deleteMany({ where: { dependentId: task.id } });
      await prisma.taskDependency.createMany({
        data: dependsOnIds.map((depId) => ({
          dependentId: task.id,
          dependencyId: depId,
        })),
        skipDuplicates: true,
      });
    }

    if (task.dueDate && new Date(task.dueDate).getTime() < Date.now()) {
      try {
        await runAutomation(AutomationTrigger.TASK_OVERDUE, {
          taskId: task.id,
          organizationId,
        });
      } catch (e) {
        console.error("Automation failed:", e);
      }
    }

    const taskWithRelations = await prisma.task.findFirst({
      where: { id: task.id },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        parentTask: { select: { id: true, title: true, status: true } },
        subtasks: { select: { id: true, title: true, status: true, priority: true } },
        reminders: true,
        dependsOn: {
          include: {
            dependency: { select: { id: true, title: true, status: true } },
          },
        },
      },
    });

    // Notify new assignee if reassigned
    if (
      input.assignedToId &&
      input.assignedToId !== existingTask.assignedToId &&
      input.assignedToId !== userId
    ) {
      try {
        await notifyTaskAssigned({
          userId: input.assignedToId,
          organizationId,
          taskId: task.id,
          taskTitle: task.title,
          actor: { id: userId },
        });
      } catch (err) {
        console.error("Failed to notify assignee on update:", err);
      }
    }

    return taskWithRelations;
  }

  /**
   * Delete single task scoped to the organization.
   */
  public static async deleteTask(
    organizationId: string,
    taskId: string,
    workspaceContext?: string | null,
    userId?: string
  ) {
    this.validateWorkspaceContext(organizationId, workspaceContext);

    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true, parentTaskId: true, title: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    // If subtask, record SUBTASK_DELETED on parent
    if (task.parentTaskId) {
      await TaskActivityService.recordActivity({
        taskId: task.parentTaskId,
        actorId: userId || null,
        type: "SUBTASK_DELETED",
        oldValue: task.title,
        metadata: { subtaskId: task.id, title: task.title },
      });
    }

    await prisma.task.delete({ where: { id: task.id } });
    return { success: true, message: "Task deleted successfully" };
  }

  /**
   * Bulk update multiple tasks (1 to 100) in ONE request with per-task reporting.
   */
  public static async bulkUpdateTasks(
    organizationId: string,
    input: BulkUpdateTasksInput,
    userId: string,
    workspaceContext?: string | null
  ): Promise<BulkUpdateResponseDTO> {
    const { taskIds } = input;
    if (!taskIds || !Array.isArray(taskIds) || taskIds.length === 0) {
      throw AppError.badRequest("taskIds array must contain at least 1 task ID");
    }

    if (taskIds.length > 100) {
      throw AppError.badRequest("Bulk update supports a maximum of 100 tasks at once");
    }

    this.validateWorkspaceContext(organizationId, input.workspaceId || workspaceContext);

    // Extract update payload from update, data, or flat fields
    const rawUpdate = input.update || input.data || {};
    const flatFields: Record<string, any> = {};
    if (input.title !== undefined) flatFields.title = input.title;
    if (input.description !== undefined) flatFields.description = input.description;
    if (input.assignedToId !== undefined) flatFields.assignedToId = input.assignedToId;
    if (input.dueDate !== undefined) flatFields.dueDate = input.dueDate;
    if (input.priority !== undefined) flatFields.priority = input.priority;
    if (input.status !== undefined) flatFields.status = input.status;
    if (input.leadId !== undefined) flatFields.leadId = input.leadId;
    if (input.dealId !== undefined) flatFields.dealId = input.dealId;
    if (input.projectId !== undefined) flatFields.projectId = input.projectId;
    if (input.parentTaskId !== undefined) flatFields.parentTaskId = input.parentTaskId;

    const mergedUpdate = { ...rawUpdate, ...flatFields };
    const { reminderMinutes, reminderType, dependsOnIds, workspaceId, ...cleanUpdateData } = mergedUpdate;

    // Validate relation IDs if being updated
    await this.validateTaskRelations(organizationId, cleanUpdateData);

    // 1. Query existing tasks for the organization matching requested IDs
    const existingTasks = await prisma.task.findMany({
      where: {
        id: { in: taskIds },
        organizationId,
      },
      select: {
        id: true,
        assignedToId: true,
        title: true,
        status: true,
        priority: true,
        dueDate: true,
      },
    });

    const existingMap = new Map<string, typeof existingTasks[0]>();
    for (const t of existingTasks) {
      existingMap.set(t.id, t);
    }

    const validTaskIds: string[] = [];
    for (const id of taskIds) {
      if (existingMap.has(id)) {
        validTaskIds.push(id);
      }
    }

    // 2. Perform updates in transaction for valid tasks
    if (validTaskIds.length > 0 && Object.keys(cleanUpdateData).length > 0) {
      const updatePayload: Record<string, any> = { ...cleanUpdateData };
      if (updatePayload.dueDate) {
        updatePayload.dueDate = new Date(updatePayload.dueDate);
      }

      await prisma.$transaction(async (tx) => {
        // Update valid tasks belonging to this organization
        await tx.task.updateMany({
          where: {
            id: { in: validTaskIds },
            organizationId,
          },
          data: updatePayload,
        });

        // Reminders update if provided
        if (reminderMinutes && reminderType) {
          await tx.taskReminder.deleteMany({
            where: { taskId: { in: validTaskIds } },
          });
          await tx.taskReminder.createMany({
            data: validTaskIds.map((taskId) => ({
              taskId,
              minutesBefore: reminderMinutes,
              reminderType,
            })),
          });
        }

        // Dependencies update if provided
        if (dependsOnIds && dependsOnIds.length > 0) {
          await tx.taskDependency.deleteMany({
            where: { dependentId: { in: validTaskIds } },
          });
          const dependencyRecords = validTaskIds.flatMap((dependentId) =>
            dependsOnIds.map((dependencyId) => ({
              dependentId,
              dependencyId,
            }))
          );
          await tx.taskDependency.createMany({
            data: dependencyRecords,
            skipDuplicates: true,
          });
        }

        // Record activities for bulk changes
        for (const taskId of validTaskIds) {
          const prev = existingMap.get(taskId);
          if (!prev) continue;

          if (cleanUpdateData.status && cleanUpdateData.status !== prev.status) {
            await TaskActivityService.recordActivity(
              {
                taskId,
                actorId: userId,
                type: "STATUS_CHANGED",
                oldValue: prev.status,
                newValue: cleanUpdateData.status,
              },
              tx
            );
          }
          if (cleanUpdateData.priority && cleanUpdateData.priority !== prev.priority) {
            await TaskActivityService.recordActivity(
              {
                taskId,
                actorId: userId,
                type: "PRIORITY_CHANGED",
                oldValue: prev.priority,
                newValue: cleanUpdateData.priority,
              },
              tx
            );
          }
        }
      });

      // Notify new assignee for reassigned tasks
      if (
        cleanUpdateData.assignedToId &&
        cleanUpdateData.assignedToId !== userId
      ) {
        for (const taskId of validTaskIds) {
          const prev = existingMap.get(taskId);
          if (prev && prev.assignedToId !== cleanUpdateData.assignedToId) {
            try {
              await notifyTaskAssigned({
                userId: cleanUpdateData.assignedToId,
                organizationId,
                taskId,
                taskTitle: prev.title,
                actor: { id: userId },
              });
            } catch (err) {
              console.error("Failed to notify in bulk update:", err);
            }
          }
        }
      }
    }

    // 3. Build per-task lightweight results preserving input order
    let totalUpdated = 0;
    let totalFailed = 0;
    const results: BulkTaskResultItem[] = [];

    for (const id of taskIds) {
      if (existingMap.has(id)) {
        totalUpdated++;
        results.push({
          taskId: id,
          success: true,
        });
      } else {
        totalFailed++;
        results.push({
          taskId: id,
          success: false,
          error: "Task does not belong to this organization or does not exist",
        });
      }
    }

    return {
      success: true,
      totalRequested: taskIds.length,
      totalUpdated,
      totalFailed,
      results,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TASK COMMENTS
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a new comment on a task.
   */
  public static async createComment(
    organizationId: string,
    taskId: string,
    authorId: string,
    input: CreateCommentInput
  ) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true, title: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    const comment = await prisma.taskComment.create({
      data: {
        taskId,
        authorId,
        content: input.content,
      },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });

    // Record COMMENT_ADDED activity
    await TaskActivityService.recordActivity({
      taskId,
      actorId: authorId,
      type: "COMMENT_ADDED",
      newValue: input.content.substring(0, 100),
      metadata: { commentId: comment.id },
    });

    return comment;
  }

  /**
   * List paginated comments for a task.
   */
  public static async listComments(
    organizationId: string,
    taskId: string,
    query: ListCommentsQuery = {}
  ) {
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

    const [comments, total] = await Promise.all([
      prisma.taskComment.findMany({
        where: { taskId },
        include: {
          author: {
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
      prisma.taskComment.count({ where: { taskId } }),
    ]);

    const pages = Math.ceil(total / limit) || 1;

    return {
      success: true,
      data: comments,
      pagination: {
        page,
        limit,
        total,
        pages,
      },
    };
  }

  /**
   * Get a specific comment by ID.
   */
  public static async getCommentById(
    organizationId: string,
    taskId: string,
    commentId: string
  ) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    const comment = await prisma.taskComment.findFirst({
      where: { id: commentId, taskId },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });

    if (!comment) {
      throw AppError.notFound("Comment not found");
    }

    return comment;
  }

  /**
   * Update own comment or allow Admin/Manager to edit.
   */
  public static async updateComment(
    organizationId: string,
    taskId: string,
    commentId: string,
    userId: string,
    userRole: string,
    input: UpdateCommentInput
  ) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    const existingComment = await prisma.taskComment.findFirst({
      where: { id: commentId, taskId },
    });

    if (!existingComment) {
      throw AppError.notFound("Comment not found");
    }

    const isAuthor = existingComment.authorId === userId;
    const isPrivileged = ["ADMIN", "CEO", "MANAGER"].includes(userRole?.toUpperCase());

    if (!isAuthor && !isPrivileged) {
      throw AppError.forbidden("You do not have permission to update this comment");
    }

    const updated = await prisma.taskComment.update({
      where: { id: commentId },
      data: { content: input.content },
      include: {
        author: {
          select: {
            id: true,
            name: true,
            email: true,
            avatarUrl: true,
          },
        },
      },
    });

    // Record COMMENT_UPDATED activity
    await TaskActivityService.recordActivity({
      taskId,
      actorId: userId,
      type: "COMMENT_UPDATED",
      oldValue: existingComment.content.substring(0, 100),
      newValue: input.content.substring(0, 100),
      metadata: { commentId },
    });

    return updated;
  }

  /**
   * Delete own comment or allow Admin/Manager to delete.
   */
  public static async deleteComment(
    organizationId: string,
    taskId: string,
    commentId: string,
    userId: string,
    userRole: string
  ) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    const existingComment = await prisma.taskComment.findFirst({
      where: { id: commentId, taskId },
    });

    if (!existingComment) {
      throw AppError.notFound("Comment not found");
    }

    const isAuthor = existingComment.authorId === userId;
    const isPrivileged = ["ADMIN", "CEO", "MANAGER"].includes(userRole?.toUpperCase());

    if (!isAuthor && !isPrivileged) {
      throw AppError.forbidden("You do not have permission to delete this comment");
    }

    await prisma.taskComment.delete({ where: { id: commentId } });

    // Record COMMENT_DELETED activity
    await TaskActivityService.recordActivity({
      taskId,
      actorId: userId,
      type: "COMMENT_DELETED",
      oldValue: existingComment.content.substring(0, 100),
      metadata: { commentId },
    });

    return { success: true, message: "Comment deleted successfully" };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // SUBTASKS
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a subtask under a parent task.
   */
  public static async createSubtask(
    organizationId: string,
    parentTaskId: string,
    input: CreateSubtaskInput,
    userId: string,
    workspaceContext?: string | null
  ) {
    const parentTask = await prisma.task.findFirst({
      where: { id: parentTaskId, organizationId },
      select: { id: true, title: true },
    });

    if (!parentTask) {
      throw AppError.notFound("Parent task not found");
    }

    return this.createTask(
      organizationId,
      { ...input, parentTaskId },
      userId,
      workspaceContext
    );
  }

  /**
   * List subtasks of a parent task.
   */
  public static async listSubtasks(
    organizationId: string,
    parentTaskId: string,
    query: ListSubtasksQuery = {},
    userId?: string,
    workspaceContext?: string | null
  ) {
    const parentTask = await prisma.task.findFirst({
      where: { id: parentTaskId, organizationId },
      select: { id: true },
    });

    if (!parentTask) {
      throw AppError.notFound("Parent task not found");
    }

    return this.listTasks(
      organizationId,
      { ...query, parentTaskId },
      userId,
      workspaceContext
    );
  }

  /**
   * Get a specific subtask under a parent task.
   */
  public static async getSubtaskById(
    organizationId: string,
    parentTaskId: string,
    subtaskId: string,
    workspaceContext?: string | null
  ) {
    this.validateWorkspaceContext(organizationId, workspaceContext);

    const subtask = await prisma.task.findFirst({
      where: {
        id: subtaskId,
        parentTaskId,
        organizationId,
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        parentTask: { select: { id: true, title: true, status: true } },
        reminders: true,
      },
    });

    if (!subtask) {
      throw AppError.notFound("Subtask not found");
    }

    return subtask;
  }

  /**
   * Update a specific subtask under a parent task.
   */
  public static async updateSubtask(
    organizationId: string,
    parentTaskId: string,
    subtaskId: string,
    input: UpdateSubtaskInput,
    userId: string,
    workspaceContext?: string | null
  ) {
    const subtask = await prisma.task.findFirst({
      where: {
        id: subtaskId,
        parentTaskId,
        organizationId,
      },
      select: { id: true },
    });

    if (!subtask) {
      throw AppError.notFound("Subtask not found");
    }

    return this.updateTask(
      organizationId,
      subtaskId,
      input,
      userId,
      workspaceContext
    );
  }

  /**
   * Delete a specific subtask under a parent task.
   */
  public static async deleteSubtask(
    organizationId: string,
    parentTaskId: string,
    subtaskId: string,
    workspaceContext?: string | null,
    userId?: string
  ) {
    const subtask = await prisma.task.findFirst({
      where: {
        id: subtaskId,
        parentTaskId,
        organizationId,
      },
      select: { id: true },
    });

    if (!subtask) {
      throw AppError.notFound("Subtask not found");
    }

    return this.deleteTask(
      organizationId,
      subtaskId,
      workspaceContext,
      userId
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // TASK DEPENDENCIES & CYCLE DETECTION
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a dependency relationship: taskId depends on dependencyId.
   * Performs server-side cycle detection before insertion.
   */
  public static async createDependency(
    organizationId: string,
    taskId: string,
    input: CreateDependencyInput,
    userId: string
  ) {
    const dependencyId = input.dependencyId || input.dependsOnTaskId || input.targetTaskId;
    if (!dependencyId) {
      throw AppError.badRequest("Dependency task ID is required");
    }

    if (taskId === dependencyId) {
      throw AppError.badRequest("A task cannot depend on itself");
    }

    // 1. Verify both tasks exist and belong to the authenticated organization
    const [dependentTask, dependencyTask] = await Promise.all([
      prisma.task.findFirst({
        where: { id: taskId, organizationId },
        select: { id: true, title: true },
      }),
      prisma.task.findFirst({
        where: { id: dependencyId, organizationId },
        select: { id: true, title: true },
      }),
    ]);

    if (!dependentTask || !dependencyTask) {
      throw AppError.notFound("Task or dependency task not found in this organization");
    }

    // 2. Check if dependency already exists
    const existing = await prisma.taskDependency.findFirst({
      where: {
        dependentId: taskId,
        dependencyId: dependencyId,
      },
    });

    if (existing) {
      throw AppError.badRequest("This dependency already exists");
    }

    // 3. Cycle Detection:
    // Adding (taskId -> dependencyId), i.e., taskId depends on dependencyId.
    // A cycle is created if dependencyId already directly or indirectly depends on taskId
    // (i.e. a path exists from dependencyId -> ... -> taskId).
    const visited = new Set<string>();
    const queue = [dependencyId];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (current === taskId) {
        throw AppError.badRequest(
          "Cannot create dependency: this would create a circular dependency cycle"
        );
      }

      if (!visited.has(current)) {
        visited.add(current);
        const currentDependencies = await prisma.taskDependency.findMany({
          where: { dependentId: current },
          select: { dependencyId: true },
        });

        for (const dep of currentDependencies) {
          if (!visited.has(dep.dependencyId)) {
            queue.push(dep.dependencyId);
          }
        }
      }
    }

    // 4. Create the dependency record
    const record = await prisma.taskDependency.create({
      data: {
        dependentId: taskId,
        dependencyId,
      },
      include: {
        dependency: {
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
          },
        },
      },
    });

    // 5. Record DEPENDENCY_ADDED activity
    await TaskActivityService.recordActivity({
      taskId,
      actorId: userId,
      type: "DEPENDENCY_ADDED",
      newValue: dependencyId,
      metadata: {
        dependencyId,
        dependencyTitle: dependencyTask.title,
      },
    });

    return {
      success: true,
      message: "Dependency created successfully",
      data: record,
    };
  }

  /**
   * List dependencies for a task (tasks it depends on, and tasks that depend on it).
   */
  public static async listDependencies(
    organizationId: string,
    taskId: string
  ) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true, title: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    const [dependsOn, dependentTasks] = await Promise.all([
      prisma.taskDependency.findMany({
        where: { dependentId: taskId },
        include: {
          dependency: {
            select: {
              id: true,
              title: true,
              status: true,
              priority: true,
              assignedTo: { select: { id: true, name: true, email: true } },
            },
          },
        },
      }),
      prisma.taskDependency.findMany({
        where: { dependencyId: taskId },
        include: {
          dependent: {
            select: {
              id: true,
              title: true,
              status: true,
              priority: true,
              assignedTo: { select: { id: true, name: true, email: true } },
            },
          },
        },
      }),
    ]);

    return {
      success: true,
      data: {
        taskId,
        dependsOn: dependsOn.map((d) => ({
          id: d.id,
          task: d.dependency,
          createdAt: d.createdAt,
        })),
        dependedOnBy: dependentTasks.map((d) => ({
          id: d.id,
          task: d.dependent,
          createdAt: d.createdAt,
        })),
      },
    };
  }

  /**
   * Delete a dependency relationship.
   */
  public static async deleteDependency(
    organizationId: string,
    taskId: string,
    dependencyId: string,
    userId: string
  ) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
    }

    // Support deleting by either the TaskDependency ID OR the target dependency task ID
    const record = await prisma.taskDependency.findFirst({
      where: {
        OR: [
          { id: dependencyId, dependentId: taskId },
          { dependentId: taskId, dependencyId: dependencyId },
        ],
      },
    });

    if (!record) {
      throw AppError.notFound("Dependency relationship not found");
    }

    await prisma.taskDependency.delete({
      where: { id: record.id },
    });

    // Record DEPENDENCY_REMOVED activity
    await TaskActivityService.recordActivity({
      taskId,
      actorId: userId,
      type: "DEPENDENCY_REMOVED",
      oldValue: record.dependencyId,
      metadata: {
        dependencyId: record.dependencyId,
      },
    });

    return {
      success: true,
      message: "Dependency removed successfully",
    };
  }
}


