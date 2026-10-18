import { Task, ProjectMemberRole, AttachmentTargetType } from "@prisma/client";
import { AuthPayload } from "../../middleware/auth";
import { AppError } from "../../shared/error";
import { ProjectContainerService } from "../projectContainer.service";
import { AttachmentAuthorizationService } from "../attachment/attachmentAuthorization.service";

export class CentralizedPermissionService {
  /**
   * Functional Role Level Helpers
   */
  public static isAdmin(role?: string): boolean {
    if (!role) return false;
    const normalized = role.toUpperCase();
    return ["ADMIN", "CEO", "CFO", "SUPER_ADMIN"].includes(normalized);
  }

  public static isManager(role?: string): boolean {
    if (!role) return false;
    const normalized = role.toUpperCase();
    return [
      "MANAGER",
      "PROJECT_MANAGER",
      "SALES_HEAD",
      "OPERATIONS_HEAD",
      "HR_MANAGER",
      "FINANCE_MANAGER",
      "MARKETING_MANAGER",
      "CLIENT_SUCCESS_MANAGER",
    ].includes(normalized);
  }

  public static isMember(role?: string): boolean {
    if (!role) return false;
    const normalized = role.toUpperCase();
    return [
      "MEMBER",
      "USER",
      "SALES_USER",
      "HR_EXECUTIVE",
      "FINANCE_EXECUTIVE",
      "MARKETING_EXECUTIVE",
      "SUPPORT_EXECUTIVE",
    ].includes(normalized);
  }

  public static isViewer(role?: string): boolean {
    if (!role) return false;
    return role.toUpperCase() === "VIEWER";
  }

  public static isPrivileged(role?: string): boolean {
    return this.isAdmin(role) || this.isManager(role);
  }

  /**
   * Pipeline Configuration Permissions
   */
  public static canManagePipeline(user?: AuthPayload): boolean {
    if (!user || !user.role) return false;
    const normalized = user.role.toUpperCase();
    return (
      this.isAdmin(normalized) ||
      ["SALES_HEAD", "OPERATIONS_HEAD", "MANAGER"].includes(normalized)
    );
  }

  public static canViewPipeline(user?: AuthPayload): boolean {
    if (!user || !user.role || !user.organizationId) return false;
    return true;
  }

  /**
   * Deal Health & Risk Detection Permissions
   */
  public static canManageDealRisk(user?: AuthPayload): boolean {
    if (!user || !user.role) return false;
    const normalized = user.role.toUpperCase();
    return (
      this.isAdmin(normalized) ||
      ["SALES_HEAD", "OPERATIONS_HEAD", "MANAGER"].includes(normalized)
    );
  }

  public static canViewDealHealth(user?: AuthPayload): boolean {
    if (!user || !user.role || !user.organizationId) return false;
    return true;
  }

  /**
   * canViewTask
   * Verifies organization match and project membership (if task is in a project).
   */
  public static async canViewTask(
    user: AuthPayload,
    task: { id: string; organizationId: string; projectId?: string | null }
  ): Promise<boolean> {
    if (task.organizationId !== user.organizationId) {
      return false;
    }

    if (this.isAdmin(user.role)) {
      return true;
    }

    if (task.projectId) {
      try {
        await ProjectContainerService.validateProjectAccess(
          user.organizationId!,
          task.projectId,
          user.userId,
          user.role,
          ProjectMemberRole.VIEWER
        );
        return true;
      } catch (err) {
        return false;
      }
    }

    return true;
  }

  /**
   * canCreateTask
   * VIEWERs are rejected. If projectId is provided, user must have MEMBER access to the project.
   */
  public static async canCreateTask(
    user: AuthPayload,
    projectId?: string | null
  ): Promise<boolean> {
    if (this.isViewer(user.role)) {
      return false;
    }

    if (this.isAdmin(user.role)) {
      return true;
    }

    if (projectId) {
      try {
        await ProjectContainerService.validateProjectAccess(
          user.organizationId!,
          projectId,
          user.userId,
          user.role,
          ProjectMemberRole.MEMBER
        );
        return true;
      } catch (err) {
        return false;
      }
    }

    return true;
  }

  /**
   * canUpdateTask
   * Action-level permission check for task mutations.
   * Being assigned to a task does NOT grant unrestricted rights.
   */
  public static async canUpdateTask(
    user: AuthPayload,
    task?: { id: string; organizationId: string; assignedToId?: string | null; projectId?: string | null },
    changes?: Record<string, any>
  ): Promise<boolean> {
    if (this.isViewer(user.role)) {
      return false;
    }

    if (!task) {
      return true;
    }

    if (task.organizationId !== user.organizationId) {
      return false;
    }

    if (this.isAdmin(user.role)) {
      return true;
    }

    // Check project permission if task belongs to a project
    if (task.projectId) {
      try {
        await ProjectContainerService.validateProjectAccess(
          user.organizationId!,
          task.projectId,
          user.userId,
          user.role,
          ProjectMemberRole.MEMBER
        );
      } catch (err) {
        return false;
      }
    }

    // If attempting to change assignment
    if (
      changes &&
      changes.assignedToId !== undefined &&
      changes.assignedToId !== task.assignedToId
    ) {
      const allowedToAssign = await this.canAssignTask(user, task);
      if (!allowedToAssign) {
        return false;
      }
    }

    return true;
  }

  /**
   * canDeleteTask
   * VIEWERs and plain Members are restricted from deleting arbitrary tasks.
   */
  public static async canDeleteTask(
    user: AuthPayload,
    task: { id: string; organizationId: string; projectId?: string | null }
  ): Promise<boolean> {
    if (this.isViewer(user.role)) {
      return false;
    }

    if (task.organizationId !== user.organizationId) {
      return false;
    }

    if (this.isAdmin(user.role)) {
      return true;
    }

    if (task.projectId) {
      try {
        await ProjectContainerService.validateProjectAccess(
          user.organizationId!,
          task.projectId,
          user.userId,
          user.role,
          ProjectMemberRole.ADMIN
        );
        return true;
      } catch (err) {
        return false;
      }
    }

    // Managers can delete tasks in their organization
    if (this.isManager(user.role)) {
      return true;
    }

    // Plain members cannot delete tasks
    return false;
  }

  /**
   * canAssignTask
   * Assignment/reassignment requires Manager or Admin, or Project Admin/Owner.
   */
  public static async canAssignTask(
    user: AuthPayload,
    task: { id: string; organizationId: string; projectId?: string | null }
  ): Promise<boolean> {
    if (this.isViewer(user.role)) {
      return false;
    }

    if (this.isAdmin(user.role) || this.isManager(user.role)) {
      return true;
    }

    if (task.projectId) {
      try {
        await ProjectContainerService.validateProjectAccess(
          user.organizationId!,
          task.projectId,
          user.userId,
          user.role,
          ProjectMemberRole.ADMIN
        );
        return true;
      } catch (err) {
        return false;
      }
    }

    return false;
  }

  /**
   * canBulkAssign
   * Bulk task assignment requires Manager or Admin privileges.
   */
  public static canBulkAssign(user: AuthPayload): boolean {
    if (this.isViewer(user.role)) {
      return false;
    }
    return this.isAdmin(user.role) || this.isManager(user.role);
  }

  /**
   * canManageRoles
   * Managing organization roles or permissions requires Admin.
   */
  public static canManageRoles(user: AuthPayload): boolean {
    return this.isAdmin(user.role);
  }

  /**
   * canImport
   * Importing data requires Manager or Admin.
   */
  public static canImport(user: AuthPayload): boolean {
    if (this.isViewer(user.role)) {
      return false;
    }
    return this.isAdmin(user.role) || this.isManager(user.role);
  }

  /**
   * canExport
   * Exporting data requires authorized access to the target entity.
   */
  public static async canExport(
    user: AuthPayload,
    entityType: AttachmentTargetType,
    entityId: string
  ): Promise<boolean> {
    try {
      await AttachmentAuthorizationService.validateTargetEntityAccess(
        user.organizationId!,
        entityType,
        entityId,
        user.userId,
        user.role,
        ProjectMemberRole.VIEWER
      );
      return true;
    } catch (err) {
      return false;
    }
  }

  /**
   * canArchive
   * Archiving requires non-viewer write permissions on the entity.
   */
  public static canArchive(user: AuthPayload): boolean {
    return !this.isViewer(user.role);
  }
  /**
   * Page Permissions
   */
  public static async canView(params: { userId: string, role: string, organizationId: string, tokenType: string, targetId: string }): Promise<boolean> {
    if (this.isAdmin(params.role) || this.isManager(params.role)) return true;
    return true; // Simplified for now
  }

  public static async canEdit(params: { userId: string, role: string, organizationId: string, tokenType: string, targetId: string }): Promise<boolean> {
    if (this.isAdmin(params.role) || this.isManager(params.role)) return true;
    return true; // Simplified for now
  }
}

