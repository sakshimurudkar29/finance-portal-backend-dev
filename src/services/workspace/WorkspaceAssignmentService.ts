import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import { TaskPriority, TaskStatus } from "@prisma/client";
import { CentralizedPermissionService } from "../permission/centralizedPermission.service";
import { AuditEventService } from "../auditEvent.service";
import { TaskAssignmentEventService } from "../taskAssignmentEvent.service";
import { TaskActivityService } from "../taskActivity.service";
import { AuthPayload } from "../../middleware/auth";
import {
  AssignPageAsTaskInput,
  AssignableScopesResponse,
  AssignmentScope,
  AssigneeType,
  BulkAssignTasksInput,
  BulkTaskAssignmentResult,
  EffectiveAssignmentResponse,
  ImportTasksFromCsvInput,
  PageTaskAssignmentResult,
  ReassignTaskInput,
} from "../../types/workspaceAssignment.types";

export class WorkspaceAssignmentService {
  /**
   * Resolve which departments and employees belong to the current organization.
   * Enforces strict multi-tenancy and role-based visibility:
   * - ADMIN: Sees all departments and employees across the organization.
   * - MANAGER: Sees only their assigned department and employees within that department.
   * - MEMBER: Sees only their own department / self.
   * - VIEWER: Sees empty scope (no assignment privileges).
   */
  public static async getAssignableScopes(
    organizationId: string,
    actor?: AuthPayload
  ): Promise<AssignableScopesResponse> {
    if (!organizationId) {
      throw AppError.badRequest("organizationId is required");
    }

    // Viewers cannot assign tasks, return empty scopes
    if (actor && CentralizedPermissionService.isViewer(actor.role)) {
      return {
        organizationId,
        departments: [],
        employees: [],
      };
    }

    let employeeWhere: any = { organizationId };

    if (actor && CentralizedPermissionService.isManager(actor.role)) {
      // Find the manager's department
      const managerEmp = await prisma.employee.findFirst({
        where: { userId: actor.userId, organizationId },
        select: { department: true },
      });
      if (!managerEmp?.department) {
        return {
          organizationId,
          departments: [],
          employees: [],
        };
      }
      employeeWhere = {
        organizationId,
        department: { equals: managerEmp.department, mode: "insensitive" },
      };
    } else if (actor && CentralizedPermissionService.isMember(actor.role)) {
      const memberEmp = await prisma.employee.findFirst({
        where: { userId: actor.userId, organizationId },
        select: { department: true },
      });
      if (!memberEmp?.department) {
        employeeWhere = { organizationId, userId: actor.userId };
      } else {
        employeeWhere = {
          organizationId,
          department: { equals: memberEmp.department, mode: "insensitive" },
        };
      }
    }

    // 1. Fetch scoped employees in this organization
    const employees = await prisma.employee.findMany({
      where: employeeWhere,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    // 2. Aggregate distinct departments and calculate member counts
    const departmentCounts = new Map<string, number>();
    for (const emp of employees) {
      if (emp.department) {
        const current = departmentCounts.get(emp.department) || 0;
        departmentCounts.set(emp.department, current + 1);
      }
    }

    const departments = Array.from(departmentCounts.entries()).map(
      ([name, memberCount]) => ({
        name,
        memberCount,
      })
    );

    // 3. Format employees list
    const employeeList = employees
      .filter((emp) => emp.user)
      .map((emp) => ({
        userId: emp.user.id,
        name: emp.user.name,
        email: emp.user.email,
        department: emp.department,
        role: emp.user.role?.name || null,
      }));

    return {
      organizationId,
      departments,
      employees: employeeList,
    };
  }

  /**
   * Centralized Assignment Authorization Validator.
   * Validates actor's role, organizational boundaries, and department boundaries.
   * Ensures Admin can assign to any scope, Manager only within their department,
   * Member only to themselves, and Viewer is rejected.
   */
  public static async validateAssignmentAuthorization(
    actor: AuthPayload,
    target: {
      assigneeType: AssigneeType;
      targetDepartment?: string;
      targetUserId?: string;
    }
  ): Promise<{
    resolvedDepartment: string | null;
    resolvedAssignedToId: string | null;
    scope: AssignmentScope;
  }> {
    const { organizationId } = actor;

    if (!organizationId) {
      throw AppError.forbidden("Organization context required");
    }

    if (CentralizedPermissionService.isViewer(actor.role)) {
      throw AppError.forbidden("You do not have permission to create or assign tasks in this workspace");
    }

    let resolvedAssignedToId: string | null = null;
    let resolvedDepartment: string | null = null;
    let scope: AssignmentScope;

    if (target.assigneeType === "USER") {
      scope = "EMPLOYEE";
      if (!target.targetUserId) {
        throw AppError.badRequest("targetUserId is required for direct user assignment");
      }

      // Verify target user belongs to the same organization
      const targetUser = await prisma.user.findFirst({
        where: {
          id: target.targetUserId,
          organizationId,
        },
        select: { id: true, name: true, email: true },
      });

      if (!targetUser) {
        throw AppError.notFound(
          "Target user does not belong to this organization or does not exist"
        );
      }

      resolvedAssignedToId = targetUser.id;

      // Check if user has an associated department
      const employee = await prisma.employee.findFirst({
        where: { userId: targetUser.id, organizationId },
        select: { department: true },
      });
      if (employee?.department) {
        resolvedDepartment = employee.department;
      }

      // Role & Boundary Enforcement for USER assignment
      if (CentralizedPermissionService.isManager(actor.role)) {
        const managerEmp = await prisma.employee.findFirst({
          where: { userId: actor.userId, organizationId },
          select: { department: true },
        });

        if (
          !managerEmp?.department ||
          !resolvedDepartment ||
          resolvedDepartment.toLowerCase() !== managerEmp.department.toLowerCase()
        ) {
          throw AppError.forbidden(
            `Managers can only assign tasks to members of their own department (${managerEmp?.department || "Unassigned"})`
          );
        }
      } else if (CentralizedPermissionService.isMember(actor.role)) {
        if (targetUser.id !== actor.userId) {
          throw AppError.forbidden("Members can only assign tasks to themselves");
        }
      }
    } else if (target.assigneeType === "DEPARTMENT") {
      scope = "DEPARTMENT";
      if (!target.targetDepartment) {
        throw AppError.badRequest("targetDepartment is required for department-level assignment");
      }

      resolvedDepartment = target.targetDepartment.trim();

      // Role & Boundary Enforcement for DEPARTMENT assignment
      if (CentralizedPermissionService.isMember(actor.role)) {
        throw AppError.forbidden("Members cannot assign tasks to department queues");
      }

      if (CentralizedPermissionService.isManager(actor.role)) {
        const managerEmp = await prisma.employee.findFirst({
          where: { userId: actor.userId, organizationId },
          select: { department: true },
        });

        if (
          !managerEmp?.department ||
          resolvedDepartment.toLowerCase() !== managerEmp.department.toLowerCase()
        ) {
          throw AppError.forbidden(
            `Managers can only assign tasks within their own department (${managerEmp?.department || "Unassigned"})`
          );
        }
      }

      if (target.targetUserId) {
        const departmentMember = await prisma.employee.findFirst({
          where: {
            userId: target.targetUserId,
            organizationId,
            department: {
              equals: resolvedDepartment,
              mode: "insensitive",
            },
          },
          select: { userId: true },
        });

        if (!departmentMember) {
          throw AppError.badRequest(
            `Target user is not a member of the '${resolvedDepartment}' department in this organization`
          );
        }

        resolvedAssignedToId = departmentMember.userId;
      } else {
        resolvedAssignedToId = null;
      }
    } else {
      throw AppError.badRequest("Invalid assigneeType provided");
    }

    return {
      resolvedDepartment,
      resolvedAssignedToId,
      scope,
    };
  }

  /**
   * Helper to format a canonical EffectiveAssignmentResponse for frontend consumption.
   */
  public static formatEffectiveAssignment(params: {
    task: any;
    scope: AssignmentScope;
    assigneeType: AssigneeType;
    department: string | null;
    actor: AuthPayload;
    previousAssigneeId?: string | null;
    source: string;
    pageContext?: { pageId: string; pageTitle: string };
    metadata?: Record<string, any>;
  }): EffectiveAssignmentResponse {
    const { task, scope, assigneeType, department, actor, previousAssigneeId, source, pageContext, metadata } = params;

    return {
      taskId: task.id,
      organizationId: task.organizationId,
      scope,
      assigneeType,
      department,
      assignedTo: task.assignedTo
        ? {
            id: task.assignedTo.id,
            name: task.assignedTo.name,
            email: task.assignedTo.email,
          }
        : null,
      assignedBy: {
        id: actor.userId,
      },
      assignedAt: task.updatedAt || task.createdAt || new Date(),
      previousAssigneeId: previousAssigneeId ?? null,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      source,
      pageContext,
      metadata,
    };
  }

  /**
   * Assign a Workspace Page as a Task.
   */
  public static async assignPageAsTask(
    input: AssignPageAsTaskInput,
    actor: AuthPayload
  ): Promise<PageTaskAssignmentResult & { effectiveAssignment: EffectiveAssignmentResponse }> {
    const { organizationId, userId: assignedById } = actor;

    if (!organizationId) {
      throw AppError.forbidden("Organization context required");
    }

    // 1. RBAC Permission Check
    const canCreate = await CentralizedPermissionService.canCreateTask(actor);
    if (!canCreate) {
      throw AppError.forbidden(
        "You do not have permission to create or assign tasks in this workspace"
      );
    }

    // 2. Organization Boundary Enforcement on Workspace Page
    const page = await prisma.workspacePage.findFirst({
      where: {
        id: input.pageId,
        organizationId,
        isArchived: false,
      },
      select: {
        id: true,
        title: true,
        organizationId: true,
        projectId: true,
      },
    });

    if (!page) {
      throw AppError.notFound(
        "Workspace page not found or does not belong to this organization"
      );
    }

    // 3. Centralized Scope Hierarchy & Target Validation
    const { resolvedDepartment, resolvedAssignedToId, scope } =
      await this.validateAssignmentAuthorization(actor, {
        assigneeType: input.assigneeType,
        targetDepartment: input.targetDepartment,
        targetUserId: input.targetUserId,
      });

    // 4. Create Task
    const taskTitle = input.title?.trim() || `[Page Task] ${page.title}`;
    const assignmentScopeLabel =
      scope === "DEPARTMENT"
        ? `Department: ${resolvedDepartment}${
            resolvedAssignedToId ? " (Assigned Member)" : " (Team Queue)"
          }`
        : `Direct Employee Assignment`;

    const descriptionParts = [
      input.description?.trim(),
      `---`,
      `**Source Page**: [${page.title}](/workspace/pages/${page.id})`,
      `**Assignment Scope**: ${assignmentScopeLabel}`,
    ].filter(Boolean);

    const taskDescription = descriptionParts.join("\n\n");

    const task = await prisma.task.create({
      data: {
        organizationId,
        title: taskTitle,
        description: taskDescription,
        assignedToId: resolvedAssignedToId,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        priority: input.priority || TaskPriority.MEDIUM,
        status: TaskStatus.TODO,
        projectId: page.projectId || null,
      },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    // 5. Audit Logging (Immutable Audit Trail)
    try {
      await AuditEventService.record({
        organizationId,
        actorId: assignedById,
        action: "WORKSPACE_PAGE_ASSIGNED_AS_TASK",
        entity: "WorkspacePage",
        entityId: page.id,
        metadata: {
          taskId: task.id,
          pageId: page.id,
          pageTitle: page.title,
          scope,
          assigneeType: input.assigneeType,
          targetDepartment: resolvedDepartment,
          targetUserId: resolvedAssignedToId,
          assignedById,
          priority: task.priority,
          dueDate: task.dueDate?.toISOString() || null,
          customMetadata: input.metadata || {},
        },
      });
    } catch (auditErr) {
      logger.error(
        { error: auditErr },
        "Failed to record workspace page task assignment audit event"
      );
    }

    // 6. Record Initial Task Activity History
    try {
      if (resolvedAssignedToId) {
        await TaskActivityService.recordActivity({
          taskId: task.id,
          actorId: assignedById,
          type: "TASK_ASSIGNED",
          oldValue: null,
          newValue: resolvedAssignedToId,
          metadata: {
            source: "WORKSPACE_PAGE",
            pageId: page.id,
            department: resolvedDepartment,
            scope,
          },
        });
      }
    } catch (actErr) {
      logger.warn({ error: actErr }, "Failed to record task activity");
    }

    // 7. Real-time Assignment Notification Event
    if (resolvedAssignedToId) {
      try {
        await TaskAssignmentEventService.publishAssignmentEvent({
          organizationId,
          taskId: task.id,
          taskTitle: task.title,
          previousAssigneeId: null,
          newAssigneeId: resolvedAssignedToId,
          actorId: assignedById,
          metadata: {
            source: "WORKSPACE_PAGE",
            pageId: page.id,
            pageTitle: page.title,
            department: resolvedDepartment,
            scope,
          },
        });
      } catch (eventErr) {
        logger.warn(
          { error: eventErr },
          "Failed to publish task assignment event"
        );
      }
    }

    const effectiveAssignment = this.formatEffectiveAssignment({
      task,
      scope,
      assigneeType: input.assigneeType,
      department: resolvedDepartment,
      actor,
      previousAssigneeId: null,
      source: "WORKSPACE_PAGE",
      pageContext: { pageId: page.id, pageTitle: page.title },
      metadata: input.metadata,
    });

    return {
      taskId: task.id,
      pageId: page.id,
      pageTitle: page.title,
      organizationId,
      scope,
      assigneeType: input.assigneeType,
      assignedToId: resolvedAssignedToId,
      department: resolvedDepartment,
      assignedById,
      status: task.status,
      priority: task.priority,
      dueDate: task.dueDate,
      createdAt: task.createdAt,
      effectiveAssignment,
    };
  }

  /**
   * Reassign an existing Task without losing assignment history.
   * Records:
   * 1. TaskActivity history log (oldValue -> newValue)
   * 2. AuditLog compliance event (actor, previousAssignee, newAssignee, reason)
   * 3. Socket.IO & notification event
   * 4. Canonical EffectiveAssignmentResponse
   */
  public static async reassignTask(
    input: ReassignTaskInput,
    actor: AuthPayload
  ): Promise<EffectiveAssignmentResponse> {
    const { organizationId, userId: actorId } = actor;

    if (!organizationId) {
      throw AppError.forbidden("Organization context required");
    }

    // 1. Verify Task exists and belongs to current organization
    const task = await prisma.task.findFirst({
      where: {
        id: input.taskId,
        organizationId,
      },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!task) {
      throw AppError.notFound("Task not found or does not belong to this organization");
    }

    // 2. Enforce Assignment Authorization via Centralized Engine
    const { resolvedDepartment, resolvedAssignedToId, scope } =
      await this.validateAssignmentAuthorization(actor, {
        assigneeType: input.assigneeType,
        targetDepartment: input.targetDepartment,
        targetUserId: input.targetUserId,
      });

    const previousAssigneeId = task.assignedToId;

    // 3. Update Task in Database
    const updatedTask = await prisma.task.update({
      where: { id: task.id },
      data: {
        assignedToId: resolvedAssignedToId,
      },
      include: {
        assignedTo: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    // 4. Preserve History in TaskActivity
    const activityType = resolvedAssignedToId
      ? previousAssigneeId
        ? "TASK_REASSIGNED"
        : "TASK_ASSIGNED"
      : "TASK_UNASSIGNED";

    try {
      await TaskActivityService.recordActivity({
        taskId: task.id,
        actorId,
        type: activityType,
        oldValue: previousAssigneeId,
        newValue: resolvedAssignedToId,
        metadata: {
          reason: input.reason,
          department: resolvedDepartment,
          scope,
          assigneeType: input.assigneeType,
          ...input.metadata,
        },
      });
    } catch (actErr) {
      logger.warn({ error: actErr }, "Failed to record task reassignment activity");
    }

    // 5. Record Audit Trail
    try {
      await AuditEventService.record({
        organizationId,
        actorId,
        action: "TASK_REASSIGNED",
        entity: "Task",
        entityId: task.id,
        metadata: {
          taskId: task.id,
          taskTitle: task.title,
          previousAssigneeId,
          newAssigneeId: resolvedAssignedToId,
          department: resolvedDepartment,
          scope,
          reason: input.reason,
          source: "MANUAL_REASSIGN",
          customMetadata: input.metadata || {},
        },
      });
    } catch (auditErr) {
      logger.error({ error: auditErr }, "Failed to record task reassignment audit event");
    }

    // 6. Emit Real-time Notification Event
    try {
      await TaskAssignmentEventService.publishAssignmentEvent({
        organizationId,
        taskId: task.id,
        taskTitle: task.title,
        previousAssigneeId,
        newAssigneeId: resolvedAssignedToId,
        actorId,
        metadata: {
          source: "TASK_REASSIGN",
          department: resolvedDepartment,
          scope,
          reason: input.reason,
        },
      });
    } catch (eventErr) {
      logger.warn({ error: eventErr }, "Failed to publish task reassignment event");
    }

    return this.formatEffectiveAssignment({
      task: updatedTask,
      scope,
      assigneeType: input.assigneeType,
      department: resolvedDepartment,
      actor,
      previousAssigneeId,
      source: "MANUAL_REASSIGN",
      metadata: input.metadata,
    });
  }

  /**
   * Bulk assign multiple tasks safely through the same assignment service.
   */
  public static async bulkAssignTasks(
    input: BulkAssignTasksInput,
    actor: AuthPayload
  ): Promise<BulkTaskAssignmentResult> {
    const successful: EffectiveAssignmentResponse[] = [];
    const failed: { taskId?: string; error: string }[] = [];

    for (const taskId of input.taskIds) {
      try {
        const result = await this.reassignTask(
          {
            taskId,
            assigneeType: input.assigneeType,
            targetDepartment: input.targetDepartment,
            targetUserId: input.targetUserId,
            reason: input.reason,
          },
          actor
        );
        successful.push(result);
      } catch (err: any) {
        failed.push({
          taskId,
          error: err?.message || "Failed to reassign task",
        });
      }
    }

    return {
      successful,
      failed,
      total: input.taskIds.length,
      successCount: successful.length,
      failureCount: failed.length,
    };
  }

  /**
   * Import tasks from CSV rows safely through the unified assignment service.
   * Prevents users from bypassing RBAC by assigning unauthorized rows.
   */
  public static async importTasksFromCsv(
    input: ImportTasksFromCsvInput,
    actor: AuthPayload
  ): Promise<BulkTaskAssignmentResult> {
    const { organizationId, userId: actorId } = actor;

    if (!organizationId) {
      throw AppError.forbidden("Organization context required");
    }

    // Role check: Viewers cannot import tasks
    if (CentralizedPermissionService.isViewer(actor.role)) {
      throw AppError.forbidden("Viewers do not have permission to import tasks");
    }

    const successful: EffectiveAssignmentResponse[] = [];
    const failed: { index: number; title: string; error: string }[] = [];

    for (let i = 0; i < input.rows.length; i++) {
      const row = input.rows[i];
      try {
        let resolvedDepartment: string | null = null;
        let resolvedAssignedToId: string | null = null;
        let scope: AssignmentScope = "ORGANIZATION";
        const assigneeType: AssigneeType =
          row.assigneeType || (row.targetUserId ? "USER" : "DEPARTMENT");

        // If row specifies any assignment, validate strictly through the unified service
        if (row.targetDepartment || row.targetUserId || row.assigneeType) {
          const validated = await this.validateAssignmentAuthorization(actor, {
            assigneeType,
            targetDepartment: row.targetDepartment,
            targetUserId: row.targetUserId,
          });
          resolvedDepartment = validated.resolvedDepartment;
          resolvedAssignedToId = validated.resolvedAssignedToId;
          scope = validated.scope;
        }

        const task = await prisma.task.create({
          data: {
            organizationId,
            title: row.title,
            description: row.description || null,
            assignedToId: resolvedAssignedToId,
            dueDate: row.dueDate ? new Date(row.dueDate) : null,
            priority: row.priority || TaskPriority.MEDIUM,
            status: TaskStatus.TODO,
            projectId: input.defaultProjectId || null,
          },
          include: {
            assignedTo: {
              select: { id: true, name: true, email: true },
            },
          },
        });

        // Record history & audit records for the imported assignment
        if (resolvedAssignedToId) {
          try {
            await TaskActivityService.recordActivity({
              taskId: task.id,
              actorId,
              type: "TASK_ASSIGNED",
              oldValue: null,
              newValue: resolvedAssignedToId,
              metadata: {
                source: "CSV_IMPORT",
                department: resolvedDepartment,
                scope,
                rowIndex: i + 1,
              },
            });
          } catch (actErr) {
            logger.warn({ error: actErr }, "Failed to record CSV import activity");
          }

          try {
            await AuditEventService.record({
              organizationId,
              actorId,
              action: "TASK_ASSIGNED_VIA_CSV",
              entity: "Task",
              entityId: task.id,
              metadata: {
                taskId: task.id,
                targetUserId: resolvedAssignedToId,
                department: resolvedDepartment,
                scope,
                source: "CSV_IMPORT",
                rowIndex: i + 1,
              },
            });
          } catch (auditErr) {
            logger.warn({ error: auditErr }, "Failed to record CSV assignment audit event");
          }
        }

        successful.push(
          this.formatEffectiveAssignment({
            task,
            scope,
            assigneeType,
            department: resolvedDepartment,
            actor,
            previousAssigneeId: null,
            source: "CSV_IMPORT",
          })
        );
      } catch (rowErr: any) {
        failed.push({
          index: i + 1,
          title: row.title,
          error: rowErr?.message || "Failed to process task row",
        });
      }
    }

    return {
      successful,
      failed,
      total: input.rows.length,
      successCount: successful.length,
      failureCount: failed.length,
    };
  }
}

export const workspaceAssignmentService = WorkspaceAssignmentService;
