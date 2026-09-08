import { prisma } from "../lib/prisma";
import { TaskPriority, TaskStatus, AutomationTrigger } from "@prisma/client";
import { runAutomation } from "./automation.service";
import { notifyTaskAssigned } from "./notificationEvent.service";
import { AppError } from "../shared/error";
import {
  CreateTaskInput,
  ListTasksQuery,
  UpdateTaskInput,
  BulkUpdateTasksInput,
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
   * Validate that related records (assignee, lead, deal, project) belong to the same organization.
   */
  public static async validateTaskRelations(
    organizationId: string,
    relations: {
      assignedToId?: string | null;
      leadId?: string | null;
      dealId?: string | null;
      projectId?: string | null;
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
    ]);

    const [assignee, lead, deal, project] = checks;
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

    const taskWithRelations = await prisma.task.findFirst({
      where: { id: task.id },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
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

    await this.validateTaskRelations(organizationId, input);

    const { reminderMinutes, reminderType, dependsOnIds, workspaceId, ...taskData } = input;

    const task = await prisma.task.update({
      where: { id: existingTask.id },
      data: {
        ...taskData,
        dueDate: taskData.dueDate ? new Date(taskData.dueDate) : undefined,
      },
      include: {
        assignedTo: true,
      },
    });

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
    workspaceContext?: string | null
  ) {
    this.validateWorkspaceContext(organizationId, workspaceContext);

    const task = await prisma.task.findFirst({
      where: { id: taskId, organizationId },
      select: { id: true },
    });

    if (!task) {
      throw AppError.notFound("Task not found");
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
}

