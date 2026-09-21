import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import { TaskPriority, TaskStatus } from "@prisma/client";
import { CentralizedPermissionService } from "../permission/centralizedPermission.service";
import { AuditEventService } from "../auditEvent.service";
import { TaskAssignmentEventService } from "../taskAssignmentEvent.service";
import { AuthPayload } from "../../middleware/auth";
import {
  AssignPageAsTaskInput,
  AssignableScopesResponse,
  AssignmentScope,
  PageTaskAssignmentResult,
} from "../../types/workspaceAssignment.types";

export class WorkspaceAssignmentService {
  /**
   * Resolve which departments and employees belong to the current organization.
   * Enforces strict multi-tenancy by scoping every lookup to organizationId.
   */
  public static async getAssignableScopes(
    organizationId: string
  ): Promise<AssignableScopesResponse> {
    if (!organizationId) {
      throw AppError.badRequest("organizationId is required");
    }

    // 1. Fetch all employees in this organization
    const employees = await prisma.employee.findMany({
      where: { organizationId },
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
   * Assign a Workspace Page as a Task.
   *
   * Flow:
   * 1. Check actor permissions via existing RBAC layer.
   * 2. Enforce organization boundary on the page lookup.
   * 3. Validate target assignee (user or department) within organization.
   * 4. Apply deterministic assignment logic.
   * 5. Create the Task linked to the page context.
   * 6. Record audit information and emit real-time assignment events.
   */
  public static async assignPageAsTask(
    input: AssignPageAsTaskInput,
    actor: AuthPayload
  ): Promise<PageTaskAssignmentResult> {
    const { organizationId, userId: assignedById } = actor;

    if (!organizationId) {
      throw AppError.forbidden("Organization context required");
    }

    // -------------------------------------------------------------------------
    // 1. RBAC Permission Check
    // -------------------------------------------------------------------------
    const canCreate = await CentralizedPermissionService.canCreateTask(actor);
    if (!canCreate) {
      throw AppError.forbidden(
        "You do not have permission to create or assign tasks in this workspace"
      );
    }

    // -------------------------------------------------------------------------
    // 2. Organization Boundary Enforcement on Workspace Page
    // -------------------------------------------------------------------------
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

    // -------------------------------------------------------------------------
    // 3. Scope Hierarchy & Target Validation
    // -------------------------------------------------------------------------
    let resolvedAssignedToId: string | null = null;
    let resolvedDepartment: string | null = null;
    let scope: AssignmentScope;

    if (input.assigneeType === "USER") {
      scope = "EMPLOYEE";
      if (!input.targetUserId) {
        throw AppError.badRequest("targetUserId is required for direct user assignment");
      }

      // Verify target user belongs to the same organization
      const targetUser = await prisma.user.findFirst({
        where: {
          id: input.targetUserId,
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
    } else if (input.assigneeType === "DEPARTMENT") {
      scope = "DEPARTMENT";
      if (!input.targetDepartment) {
        throw AppError.badRequest(
          "targetDepartment is required for department-level assignment"
        );
      }

      resolvedDepartment = input.targetDepartment.trim();

      // Deterministic behavior for department assignment:
      // Case A: Specific department member also chosen -> assign task directly to member while tagging department.
      // Case B: No individual member chosen -> assign to department queue (assignedToId = null).
      if (input.targetUserId) {
        const departmentMember = await prisma.employee.findFirst({
          where: {
            userId: input.targetUserId,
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

    // -------------------------------------------------------------------------
    // 4. Create Task with Page Context & Deterministic Scope Metadata
    // -------------------------------------------------------------------------
    const taskTitle =
      input.title?.trim() || `[Page Task] ${page.title}`;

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
    });

    // -------------------------------------------------------------------------
    // 5. Audit Logging (Immutable Audit Trail)
    // -------------------------------------------------------------------------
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

    // -------------------------------------------------------------------------
    // 6. Real-time Assignment Notification Event
    // -------------------------------------------------------------------------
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
    };
  }
}

export const workspaceAssignmentService = WorkspaceAssignmentService;
