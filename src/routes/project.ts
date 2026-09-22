import { Router, Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { generateCSV } from "../utils/csv";
import { ProjectContainerService } from "../services/projectContainer.service";
import {
  createProjectSchema,
  updateProjectSchema,
  createProjectTaskSchema,
  listProjectTasksQuerySchema,
  createProjectPageSchema,
  listProjectPagesQuerySchema,
  linkProjectFileSchema,
  listProjectFilesQuerySchema,
  addProjectMemberSchema,
  updateProjectMemberSchema,
} from "../validators/project.validator";
import { ProjectMemberRole } from "@prisma/client";
import { logger } from "../shared/logger";
import { DomainEventService } from "../services/domainEvent.service";

export const projectRouter = Router();

async function validateClient(clientId: string, organizationId: string) {
  const client = await prisma.client.findFirst({
    where: {
      id: clientId,
      organizationId,
    },
  });

  if (!client) {
    throw AppError.badRequest("Invalid clientId.");
  }
}

// ────────────────────────────────────────────────────────────────────────────
// PROJECT CRUD
// ────────────────────────────────────────────────────────────────────────────

/**
 * Controller handler for project creation.
 */
async function handleCreateProject(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const body = createProjectSchema.parse(req.body);

    if (body.clientId) {
      await validateClient(body.clientId, organizationId);
    }

    const project = await prisma.project.create({
      data: {
        organizationId,
        name: body.name,
        description: body.description,
        clientId: body.clientId,
        status: body.status,
        startDate: body.startDate ? new Date(body.startDate) : undefined,
        endDate: body.endDate ? new Date(body.endDate) : undefined,
      },
    });

    // Automatically add creator as OWNER member if userId is present
    if (req.user?.userId) {
      await prisma.projectMember.create({
        data: {
          projectId: project.id,
          userId: req.user.userId,
          role: ProjectMemberRole.OWNER,
        },
      }).catch(() => {
        // Safe ignore on seed or concurrent tests
      });
    }

    return res.status(201).json(project);
  } catch (err) {
    return next(err);
  }
}

/**
 * @openapi
 * /projects/create:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Create a new project (legacy alias)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               clientId:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [NEW, PLANNING, ACTIVE, ON_HOLD, COMPLETED]
 *               startDate:
 *                 type: string
 *                 format: date-time
 *               endDate:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       201:
 *         description: Project created successfully
 */
projectRouter.post("/create", handleCreateProject);

/**
 * @openapi
 * /projects:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Create a new project
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               clientId:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [NEW, PLANNING, ACTIVE, ON_HOLD, COMPLETED]
 *               startDate:
 *                 type: string
 *                 format: date-time
 *               endDate:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       201:
 *         description: Project created successfully
 */
projectRouter.post("/", handleCreateProject);

/**
 * @openapi
 * /projects:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Get all projects
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Projects fetched successfully
 */
projectRouter.get("/", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const page = Math.max(1, parseInt(req.query.page as string, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string, 10) || 50));
    const skip = (page - 1) * limit;

    const projects = await prisma.project.findMany({
      where: {
        organizationId,
      },
      skip,
      take: limit,
      include: {
        client: true,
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
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(projects);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/export:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Export projects as CSV
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CSV file generated
 */
projectRouter.get("/export", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const projects = await prisma.project.findMany({
      where: {
        organizationId,
      },
      include: {
        client: true,
      },
    });

    const formatted = projects.map((project) => ({
      id: project.id,
      name: project.name,
      description: project.description || "",
      client: project.client?.name || "",
      status: project.status,
      startDate: project.startDate?.toISOString() || "",
      endDate: project.endDate?.toISOString() || "",
      createdAt: project.createdAt.toISOString(),
    }));

    if (formatted.length === 0) {
      const emptyCSV =
        "id,name,description,client,status,startDate,endDate,createdAt\n";

      res.header("Content-Type", "text/csv");
      res.attachment(`projects-${Date.now()}.csv`);

      return res.send(emptyCSV);
    }

    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");
    res.attachment(`projects-${Date.now()}.csv`);

    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Get project by ID with relation summary
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Project fetched successfully
 *       404:
 *         description: Project not found
 */
projectRouter.get("/:id", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const result = await ProjectContainerService.getProjectDetails(
      organizationId,
      req.params.id,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result.data);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}:
 *   patch:
 *     tags:
 *       - Projects
 *     summary: Update project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               clientId:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [NEW, PLANNING, ACTIVE, ON_HOLD, COMPLETED]
 *               startDate:
 *                 type: string
 *                 format: date-time
 *               endDate:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Project updated successfully
 *       404:
 *         description: Project not found
 */
projectRouter.patch("/:id", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    await ProjectContainerService.validateProjectAccess(
      organizationId,
      req.params.id,
      req.user?.userId,
      req.user?.role,
      ProjectMemberRole.ADMIN
    );

    const body = updateProjectSchema.parse(req.body);

    if (body.clientId) {
      await validateClient(body.clientId, organizationId);
    }

    const data: any = {};
    if (body.name !== undefined) data.name = body.name;
    if (body.description !== undefined) data.description = body.description;
    if (body.clientId !== undefined) data.clientId = body.clientId;
    if (body.status !== undefined) data.status = body.status;
    if (body.startDate !== undefined) {
      data.startDate = body.startDate ? new Date(body.startDate) : null;
    }
    if (body.endDate !== undefined) {
      data.endDate = body.endDate ? new Date(body.endDate) : null;
    }

    const project = await prisma.project.update({
      where: {
        id: req.params.id,
      },
      data,
    });

    return res.json(project);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}:
 *   delete:
 *     tags:
 *       - Projects
 *     summary: Delete project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Project deleted successfully
 *       404:
 *         description: Project not found
 */
projectRouter.delete("/:id", async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    await ProjectContainerService.validateProjectAccess(
      organizationId,
      req.params.id,
      req.user?.userId,
      req.user?.role,
      ProjectMemberRole.OWNER
    );

    await prisma.project.delete({
      where: {
        id: req.params.id,
      },
    });

    return res.json({
      success: true,
      message: "Project deleted successfully",
    });
  } catch (err) {
    return next(err);
  }
});

// ────────────────────────────────────────────────────────────────────────────
// PROJECT ↔ TASKS (First-Class Container)
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /projects/{projectId}/tasks:
 *   post:
 *     tags:
 *       - Project Tasks
 *     summary: Create a task under a project (inherits projectId)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               assignedToId:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *               priority:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH]
 *               status:
 *                 type: string
 *                 enum: [TODO, IN_PROGRESS, DONE]
 *     responses:
 *       201:
 *         description: Task created and linked to project
 *       404:
 *         description: Project not found
 */
async function handleCreateProjectTask(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const body = createProjectTaskSchema.parse(req.body);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const task = await ProjectContainerService.createProjectTask(
      organizationId,
      projectId,
      body,
      req.user!.userId,
      req.user?.role,
      body.workspaceId || workspaceHeader
    );

    return res.status(201).json(task);
  } catch (err) {
    return next(err);
  }
}

projectRouter.post("/:projectId/tasks", handleCreateProjectTask);

/**
 * @openapi
 * /projects/{projectId}/tasks:
 *   get:
 *     tags:
 *       - Project Tasks
 *     summary: List tasks belonging to a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [TODO, IN_PROGRESS, DONE]
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [LOW, MEDIUM, HIGH]
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: List of project tasks
 *       404:
 *         description: Project not found
 */
async function handleListProjectTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const query = listProjectTasksQuerySchema.parse(req.query);

    const result = await ProjectContainerService.listProjectTasks(
      organizationId,
      projectId,
      query,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.get("/:projectId/tasks", handleListProjectTasks);

// ────────────────────────────────────────────────────────────────────────────
// PROJECT ↔ PAGES (Documentation Container)
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /projects/{projectId}/pages:
 *   post:
 *     tags:
 *       - Project Pages
 *     summary: Create a documentation page under a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *             properties:
 *               title:
 *                 type: string
 *               icon:
 *                 type: string
 *               coverImage:
 *                 type: string
 *               parentId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Project page created successfully
 *       404:
 *         description: Project not found
 */
async function handleCreateProjectPage(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const body = createProjectPageSchema.parse(req.body);

    const result = await ProjectContainerService.createProjectPage(
      organizationId,
      projectId,
      body,
      req.user!.userId,
      req.user?.role
    );

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.post("/:projectId/pages", handleCreateProjectPage);

/**
 * @openapi
 * /projects/{projectId}/pages:
 *   get:
 *     tags:
 *       - Project Pages
 *     summary: List pages belonging to a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: parentId
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: List of project pages
 *       404:
 *         description: Project not found
 */
async function handleListProjectPages(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const query = listProjectPagesQuerySchema.parse(req.query);

    const result = await ProjectContainerService.listProjectPages(
      organizationId,
      projectId,
      query,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.get("/:projectId/pages", handleListProjectPages);

// ────────────────────────────────────────────────────────────────────────────
// PROJECT ↔ FILES (File Container)
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /projects/{projectId}/files:
 *   post:
 *     tags:
 *       - Project Files
 *     summary: Link an uploaded file to a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - fileUploadId
 *             properties:
 *               fileUploadId:
 *                 type: string
 *     responses:
 *       200:
 *         description: File linked to project successfully
 *       404:
 *         description: Project or file not found
 */
async function handleLinkProjectFile(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const body = linkProjectFileSchema.parse(req.body);

    const result = await ProjectContainerService.linkProjectFile(
      organizationId,
      projectId,
      body.fileUploadId,
      req.user!.userId,
      req.user?.role
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.post("/:projectId/files", handleLinkProjectFile);

/**
 * @openapi
 * /projects/{projectId}/files:
 *   get:
 *     tags:
 *       - Project Files
 *     summary: List files belonging to a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: List of project files
 *       404:
 *         description: Project not found
 */
async function handleListProjectFiles(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const query = listProjectFilesQuerySchema.parse(req.query);

    const result = await ProjectContainerService.listProjectFiles(
      organizationId,
      projectId,
      query,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.get("/:projectId/files", handleListProjectFiles);

// ────────────────────────────────────────────────────────────────────────────
// PROJECT MEMBERS & ROLES
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /projects/{projectId}/members:
 *   post:
 *     tags:
 *       - Project Members
 *     summary: Add member to project with role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - userId
 *             properties:
 *               userId:
 *                 type: string
 *               role:
 *                 type: string
 *                 enum: [OWNER, ADMIN, MEMBER, VIEWER]
 *                 default: MEMBER
 *     responses:
 *       201:
 *         description: Member added successfully
 *       400:
 *         description: User does not belong to organization
 *       404:
 *         description: Project not found
 */
async function handleAddProjectMember(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const body = addProjectMemberSchema.parse(req.body);

    const result = await ProjectContainerService.addProjectMember(
      organizationId,
      projectId,
      body.userId,
      body.role,
      req.user?.userId,
      req.user?.role
    );

    return res.status(201).json(result.data);
  } catch (err) {
    return next(err);
  }
}

projectRouter.post("/:projectId/members", handleAddProjectMember);

/**
 * @openapi
 * /projects/{projectId}/members:
 *   get:
 *     tags:
 *       - Project Members
 *     summary: List all members of a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of project members with roles
 *       404:
 *         description: Project not found
 */
async function handleListProjectMembers(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;

    const result = await ProjectContainerService.listProjectMembers(
      organizationId,
      projectId,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.get("/:projectId/members", handleListProjectMembers);

/**
 * @openapi
 * /projects/{projectId}/members/{memberId}:
 *   patch:
 *     tags:
 *       - Project Members
 *     summary: Update project member role
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: memberId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - role
 *             properties:
 *               role:
 *                 type: string
 *                 enum: [OWNER, ADMIN, MEMBER, VIEWER]
 *     responses:
 *       200:
 *         description: Member role updated successfully
 *       404:
 *         description: Project or member not found
 */
async function handleUpdateProjectMember(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;
    const body = updateProjectMemberSchema.parse(req.body);

    const result = await ProjectContainerService.updateProjectMember(
      organizationId,
      projectId,
      req.params.memberId,
      body.role,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result.data);
  } catch (err) {
    return next(err);
  }
}

projectRouter.patch("/:projectId/members/:memberId", handleUpdateProjectMember);

/**
 * @openapi
 * /projects/{projectId}/members/{memberId}:
 *   delete:
 *     tags:
 *       - Project Members
 *     summary: Remove a member from a project
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: projectId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: memberId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Member removed from project
 *       404:
 *         description: Project or membership not found
 */
async function handleRemoveProjectMember(req: Request, res: Response, next: NextFunction) {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const projectId = req.params.projectId || req.params.id;

    const result = await ProjectContainerService.removeProjectMember(
      organizationId,
      projectId,
      req.params.memberId,
      req.user?.userId,
      req.user?.role
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
}

projectRouter.delete("/:projectId/members/:memberId", handleRemoveProjectMember);

// ────────────────────────────────────────────────────────────────────────────
// PROJECT MILESTONES (Legacy Compatibility)
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /projects/{id}/milestones:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Create project milestone
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               dueDate:
 *                 type: string
 *     responses:
 *       201:
 *         description: Milestone created successfully
 */
projectRouter.post("/:id/milestones", async (req, res, next) => {
  try {
    const milestone = await prisma.projectMilestone.create({
      data: {
        projectId: req.params.id,
        title: req.body.title,
        description: req.body.description,
        dueDate: req.body.dueDate
          ? new Date(req.body.dueDate)
          : undefined,
      },
    });

    const organizationId =
      req.user?.organizationId ||
      (
        await prisma.project.findUnique({
          where: { id: milestone.projectId },
          select: { organizationId: true },
        })
      )?.organizationId;

    if (organizationId) {
      try {
        await DomainEventService.publish({
          eventType: "project.milestone_created",
          entityType: "PROJECT_MILESTONE",
          organizationId,
          entityId: milestone.id,
          actorId: req.user?.userId,
          projectId: milestone.projectId,
          title: milestone.title,
          description: milestone.description,
          dueDate: milestone.dueDate ? milestone.dueDate.toISOString() : null,
        });
      } catch (eventErr) {
        logger.error(
          { err: eventErr, milestoneId: milestone.id, organizationId },
          "Failed to publish project.milestone_created domain event"
        );
      }
    }

    return res.status(201).json(milestone);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}/milestones:
 *   get:
 *     tags:
 *       - Projects
 *     summary: Get project milestones
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Milestones fetched successfully
 */
projectRouter.get("/:id/milestones", async (req, res, next) => {
  try {
    const milestones = await prisma.projectMilestone.findMany({
      where: {
        projectId: req.params.id,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(milestones);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}/milestones/{milestoneId}:
 *   patch:
 *     tags:
 *       - Projects
 *     summary: Update a project milestone
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: milestoneId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date
 *     responses:
 *       200:
 *         description: Milestone updated successfully
 *       404:
 *         description: Project or milestone not found
 */
projectRouter.patch("/:id/milestones/:milestoneId", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const project = await prisma.project.findFirst({
      where: { id: req.params.id, organizationId },
      select: { id: true },
    });

    if (!project) {
      return next(AppError.notFound("Project not found"));
    }

    const milestone = await prisma.projectMilestone.findFirst({
      where: { id: req.params.milestoneId, projectId: project.id },
      select: { id: true },
    });

    if (!milestone) {
      return next(AppError.notFound("Milestone not found"));
    }

    const data: any = {};
    if (typeof req.body.title === "string") data.title = req.body.title;
    if (typeof req.body.description === "string") data.description = req.body.description;
    if (req.body.dueDate !== undefined) {
      data.dueDate = req.body.dueDate ? new Date(req.body.dueDate) : null;
    }

    const updated = await prisma.projectMilestone.update({
      where: { id: milestone.id },
      data,
    });

    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}/milestones/{milestoneId}:
 *   delete:
 *     tags:
 *       - Projects
 *     summary: Delete a project milestone
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: milestoneId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Milestone deleted successfully
 *       404:
 *         description: Project or milestone not found
 */
projectRouter.delete("/:id/milestones/:milestoneId", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const project = await prisma.project.findFirst({
      where: { id: req.params.id, organizationId },
      select: { id: true },
    });

    if (!project) {
      return next(AppError.notFound("Project not found"));
    }

    const milestone = await prisma.projectMilestone.findFirst({
      where: { id: req.params.milestoneId, projectId: project.id },
      select: { id: true },
    });

    if (!milestone) {
      return next(AppError.notFound("Milestone not found"));
    }

    await prisma.projectMilestone.delete({ where: { id: milestone.id } });

    return res.json({ success: true, message: "Milestone deleted" });
  } catch (err) {
    return next(err);
  }
});
