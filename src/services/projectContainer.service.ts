import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { TaskService } from "./task.service";
import {
  CreateProjectPageInput,
  ListProjectPagesQuery,
  ListProjectTasksQuery,
  ListProjectFilesQuery,
} from "../validators/project.validator";
import { ProjectMemberRole } from "@prisma/client";
import { AuditEventService } from "./auditEvent.service";

export class ProjectContainerService {
  /**
   * Validate that the project exists, belongs to the organization,
   * and that the user has appropriate access if role checking is required.
   */
  public static async validateProjectAccess(
    organizationId: string,
    projectId: string,
    userId?: string,
    userRole?: string,
    requiredProjectRole?: ProjectMemberRole
  ) {
    if (!projectId) {
      throw AppError.badRequest("Project ID is required");
    }

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId,
      },
      include: {
        members: true,
      },
    });

    if (!project) {
      throw AppError.notFound("Project not found or belongs to another organization");
    }

    // If userId is provided, check project-level permissions unless user is org ADMIN or CEO
    if (userId) {
      const isOrgAdmin = userRole === "ADMIN" || userRole === "CEO" || userRole === "SUPER_ADMIN";
      if (!isOrgAdmin) {
        // If project has defined members, verify caller is a member
        const memberRecord = project.members.find((m) => m.userId === userId);
        if (project.members.length > 0 && !memberRecord) {
          throw AppError.forbidden("You do not have access to this project");
        }

        // If a specific project role is required
        if (requiredProjectRole && memberRecord) {
          const roleHierarchy: Record<ProjectMemberRole, number> = {
            OWNER: 4,
            ADMIN: 3,
            MEMBER: 2,
            VIEWER: 1,
          };
          const userLevel = roleHierarchy[memberRecord.role] || 0;
          const requiredLevel = roleHierarchy[requiredProjectRole] || 0;
          if (userLevel < requiredLevel) {
            throw AppError.forbidden(`Requires ${requiredProjectRole} role on this project`);
          }
        }
      }
    }

    return project;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Project Tasks
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a task strictly scoped to a project.
   * Forces task.projectId to be the project from the URL route.
   */
  public static async createProjectTask(
    organizationId: string,
    projectId: string,
    input: any,
    userId: string,
    userRole?: string,
    workspaceContext?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, userId, userRole);

    // Enforce projectId from route context — client cannot override with a different project ID
    const taskData = {
      ...input,
      projectId,
    };

    return TaskService.createTask(organizationId, taskData, userId, workspaceContext);
  }

  /**
   * List tasks belonging to a specific project with filtering and pagination.
   */
  public static async listProjectTasks(
    organizationId: string,
    projectId: string,
    query: ListProjectTasksQuery,
    userId?: string,
    userRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, userId, userRole);

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
      projectId,
    };

    if (query.status) where.status = query.status;
    if (query.priority) where.priority = query.priority;
    if (query.assignedToId) where.assignedToId = query.assignedToId;
    if (query.dueDate) where.dueDate = new Date(query.dueDate);
    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: "insensitive" } },
        { description: { contains: query.search, mode: "insensitive" } },
      ];
    }

    const [tasks, total] = await Promise.all([
      prisma.task.findMany({
        where,
        include: {
          assignedTo: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
          subtasks: {
            select: { id: true, title: true, status: true, priority: true },
          },
          _count: {
            select: { comments: true, subtasks: true, dependencies: true, activities: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.task.count({ where }),
    ]);

    const pages = Math.ceil(total / limit) || 1;

    return {
      success: true,
      data: tasks,
      pagination: {
        page,
        limit,
        total,
        pages,
      },
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Project Pages
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Create a workspace page scoped to a project.
   */
  public static async createProjectPage(
    organizationId: string,
    projectId: string,
    input: CreateProjectPageInput,
    userId: string,
    userRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, userId, userRole);

    if (input.parentId) {
      const parent = await prisma.workspacePage.findFirst({
        where: { id: input.parentId, organizationId },
        select: { id: true, projectId: true },
      });

      if (!parent) {
        throw AppError.notFound("Parent page not found or belongs to another organization");
      }

      // If parent has a projectId, verify it belongs to this same project
      if (parent.projectId && parent.projectId !== projectId) {
        throw AppError.badRequest("Parent page belongs to a different project");
      }
    }

    const page = await prisma.workspacePage.create({
      data: {
        title: input.title,
        icon: input.icon,
        coverImage: input.coverImage,
        parentId: input.parentId,
        projectId,
        organizationId,
        createdById: userId,
      },
      include: {
        createdBy: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    return {
      success: true,
      data: page,
    };
  }

  /**
   * List pages belonging to a specific project.
   */
  public static async listProjectPages(
    organizationId: string,
    projectId: string,
    query: ListProjectPagesQuery,
    userId?: string,
    userRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, userId, userRole);

    const page = query.page || 1;
    const limit = query.limit || 50;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
      projectId,
    };

    if (query.parentId !== undefined) {
      where.parentId = query.parentId === "null" || query.parentId === "" ? null : query.parentId;
    }
    if (query.isArchived !== undefined) {
      where.isArchived = query.isArchived;
    } else {
      where.isArchived = false;
    }
    if (query.search) {
      where.title = { contains: query.search, mode: "insensitive" };
    }

    const [pages, total] = await Promise.all([
      prisma.workspacePage.findMany({
        where,
        include: {
          createdBy: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
          children: {
            where: { isArchived: false },
            select: { id: true, title: true, icon: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          },
          _count: {
            select: { blocks: true, comments: true },
          },
        },
        orderBy: { createdAt: "asc" },
        skip,
        take: limit,
      }),
      prisma.workspacePage.count({ where }),
    ]);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      success: true,
      data: pages,
      pagination: {
        page,
        limit,
        total,
        pages: totalPages,
      },
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Project Files
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Link an existing file upload to a project.
   */
  public static async linkProjectFile(
    organizationId: string,
    projectId: string,
    fileUploadId: string,
    userId: string,
    userRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, userId, userRole);

    const file = await prisma.fileUpload.findFirst({
      where: {
        id: fileUploadId,
        organizationId,
      },
    });

    if (!file) {
      throw AppError.notFound("File not found or belongs to another organization");
    }

    const updated = await prisma.fileUpload.update({
      where: { id: fileUploadId },
      data: { projectId },
      include: {
        uploadedBy: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    return {
      success: true,
      data: updated,
    };
  }

  /**
   * List files belonging to a specific project.
   */
  public static async listProjectFiles(
    organizationId: string,
    projectId: string,
    query: ListProjectFilesQuery,
    userId?: string,
    userRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, userId, userRole);

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
      projectId,
    };

    if (query.detectedType) {
      where.detectedType = query.detectedType;
    }
    if (query.search) {
      where.fileName = { contains: query.search, mode: "insensitive" };
    }

    const [files, total] = await Promise.all([
      prisma.fileUpload.findMany({
        where,
        include: {
          uploadedBy: {
            select: { id: true, name: true, email: true, avatarUrl: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.fileUpload.count({ where }),
    ]);

    const pages = Math.ceil(total / limit) || 1;

    return {
      success: true,
      data: files,
      pagination: {
        page,
        limit,
        total,
        pages,
      },
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Project Members
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Add a member to a project with a role.
   */
  public static async addProjectMember(
    organizationId: string,
    projectId: string,
    targetUserId: string,
    role: ProjectMemberRole = ProjectMemberRole.MEMBER,
    callerUserId?: string,
    callerUserRole?: string
  ) {
    await this.validateProjectAccess(
      organizationId,
      projectId,
      callerUserId,
      callerUserRole,
      ProjectMemberRole.ADMIN
    );

    // Verify target user belongs to the same organization
    const targetUser = await prisma.user.findFirst({
      where: {
        id: targetUserId,
        organizationId,
      },
      select: { id: true, name: true, email: true, avatarUrl: true },
    });

    if (!targetUser) {
      throw AppError.badRequest("User does not belong to this organization");
    }

    // Upsert project member
    const member = await prisma.projectMember.upsert({
      where: {
        projectId_userId: {
          projectId,
          userId: targetUserId,
        },
      },
      update: {
        role,
      },
      create: {
        projectId,
        userId: targetUserId,
        role,
      },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    await AuditEventService.record({
      organizationId,
      userId: callerUserId || "SYSTEM",
      action: "PROJECT_MEMBER_ADDED",
      entity: "ProjectMember",
      entityId: member.id,
      details: {
        projectId,
        targetUserId,
        role,
      },
    });

    return {
      success: true,
      data: member,
    };
  }

  /**
   * List all members of a project.
   */
  public static async listProjectMembers(
    organizationId: string,
    projectId: string,
    callerUserId?: string,
    callerUserRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, callerUserId, callerUserRole);

    const members = await prisma.projectMember.findMany({
      where: { projectId },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return {
      success: true,
      data: members,
    };
  }

  /**
   * Update the role of a project member.
   */
  public static async updateProjectMember(
    organizationId: string,
    projectId: string,
    memberId: string,
    newRole: ProjectMemberRole,
    callerUserId?: string,
    callerUserRole?: string
  ) {
    await this.validateProjectAccess(
      organizationId,
      projectId,
      callerUserId,
      callerUserRole,
      ProjectMemberRole.ADMIN
    );

    const member = await prisma.projectMember.findFirst({
      where: {
        id: memberId,
        projectId,
      },
    });

    if (!member) {
      throw AppError.notFound("Project member not found");
    }

    const updated = await prisma.projectMember.update({
      where: { id: memberId },
      data: { role: newRole },
      include: {
        user: {
          select: { id: true, name: true, email: true, avatarUrl: true },
        },
      },
    });

    await AuditEventService.record({
      organizationId,
      userId: callerUserId || "SYSTEM",
      action: "PROJECT_MEMBER_ROLE_UPDATED",
      entity: "ProjectMember",
      entityId: updated.id,
      details: {
        projectId,
        memberId,
        oldRole: member.role,
        newRole,
      },
    });

    return {
      success: true,
      data: updated,
    };
  }

  /**
   * Remove a member from a project.
   */
  public static async removeProjectMember(
    organizationId: string,
    projectId: string,
    memberId: string,
    callerUserId?: string,
    callerUserRole?: string
  ) {
    await this.validateProjectAccess(
      organizationId,
      projectId,
      callerUserId,
      callerUserRole,
      ProjectMemberRole.ADMIN
    );

    const member = await prisma.projectMember.findFirst({
      where: {
        id: memberId,
        projectId,
      },
    });

    if (!member) {
      throw AppError.notFound("Project member not found");
    }

    // Prevent removing the last owner
    if (member.role === ProjectMemberRole.OWNER) {
      const ownerCount = await prisma.projectMember.count({
        where: {
          projectId,
          role: ProjectMemberRole.OWNER,
        },
      });
      if (ownerCount <= 1) {
        throw AppError.badRequest("Cannot remove the last owner of the project");
      }
    }

    await prisma.projectMember.delete({
      where: { id: memberId },
    });

    await AuditEventService.record({
      organizationId,
      userId: callerUserId || "SYSTEM",
      action: "PROJECT_MEMBER_REMOVED",
      entity: "ProjectMember",
      entityId: memberId,
      details: {
        projectId,
        removedUserId: member.userId,
        role: member.role,
      },
    });

    return {
      success: true,
      message: "Member removed from project",
    };
  }

  /**
   * Get project details including summary relation counts.
   */
  public static async getProjectDetails(
    organizationId: string,
    projectId: string,
    callerUserId?: string,
    callerUserRole?: string
  ) {
    await this.validateProjectAccess(organizationId, projectId, callerUserId, callerUserRole);

    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        organizationId,
      },
      include: {
        client: true,
        milestones: {
          orderBy: { createdAt: "asc" },
        },
        members: {
          include: {
            user: {
              select: { id: true, name: true, email: true, avatarUrl: true },
            },
          },
        },
        _count: {
          select: {
            tasks: true,
            pages: true,
            files: true,
            members: true,
            milestones: true,
          },
        },
      },
    });

    if (!project) {
      throw AppError.notFound("Project not found");
    }

    return {
      success: true,
      data: {
        ...project,
        counts: project._count,
      },
    };
  }
}
