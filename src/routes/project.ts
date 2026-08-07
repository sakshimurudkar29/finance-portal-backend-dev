import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { generateCSV } from "../utils/csv";

export const projectRouter = Router();


const createProjectSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  clientId: z.string().optional(),
  status: z.enum([
  "PLANNING",
  "ACTIVE",
  "ON_HOLD",
  "COMPLETED",
]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

const updateProjectSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  clientId: z.string().optional(),
  status: z.enum([
  "PLANNING",
  "ACTIVE",
  "ON_HOLD",
  "COMPLETED",
]).optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});



const addMemberSchema = z.object({
  userId: z.string(),
});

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


/**
 * @openapi
 * /projects/create:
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
 *               startDate:
 *                 type: string
 *               endDate:
 *                 type: string
 *     responses:
 *       201:
 *         description: Project created successfully
 */
projectRouter.post("/create", async (req, res, next) => {
  try {
    const body = createProjectSchema.parse(req.body);

    if (body.clientId) {
      await validateClient(body.clientId, req.user!.organizationId!);
    }

    const project = await prisma.project.create({
      data: {
        organizationId: req.user!.organizationId!,
        name: body.name,
        description: body.description,
        clientId: body.clientId,
        status: body.status,
        startDate: body.startDate
          ? new Date(body.startDate)
          : undefined,
        endDate: body.endDate
          ? new Date(body.endDate)
          : undefined,
      },
    });

    return res.status(201).json(project);
  } catch (err) {
    return next(err);
  }
});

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
    const projects = await prisma.project.findMany({
      where: {
        organizationId: req.user!.organizationId!,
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
 *     summary: Get project by id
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
 */
projectRouter.get("/:id", async (req, res, next) => {
  try {
    const project = await prisma.project.findUnique({
      where: {
        id: req.params.id,
      },
      include: {
        milestones: true,
        members: true,
      },
    });

    return res.json(project);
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
 *               startDate:
 *                 type: string
 *               endDate:
 *                 type: string
 *     responses:
 *       200:
 *         description: Project updated successfully
 */
projectRouter.patch("/:id", async (req, res, next) => {
  try {
    const body = updateProjectSchema.parse(req.body);

    if (body.clientId) {
      await validateClient(body.clientId, req.user!.organizationId!);
    }

    const project = await prisma.project.update({
      where: {
        id: req.params.id,
      },
      data: {
        name: body.name,
        description: body.description,
        clientId: body.clientId,
        status: body.status,
        startDate: body.startDate
          ? new Date(body.startDate)
          : undefined,
        endDate: body.endDate
          ? new Date(body.endDate)
          : undefined,
      },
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
 */
projectRouter.delete("/:id", async (req, res, next) => {
  try {
    await prisma.project.delete({
      where: {
        id: req.params.id,
      },
    });

    return res.json({
      success: true,
    });
  } catch (err) {
    return next(err);
  }
});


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
 *     description: Updates one or more fields of a milestone. The parent project must belong to the authenticated user's organization.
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
 *     description: Deletes a milestone from a project. The parent project must belong to the authenticated user's organization.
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


/**
 * @openapi
 * /projects/{id}/members:
 *   post:
 *     tags:
 *       - Projects
 *     summary: Add member to project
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
 *               - userId
 *             properties:
 *               userId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Member added successfully
 */
projectRouter.post("/:id/members", async (req, res, next) => {
  try {
    const body = addMemberSchema.parse(req.body);

    const member = await prisma.projectMember.create({
      data: {
        projectId: req.params.id,
        userId: body.userId,
      },
    });

    return res.status(201).json(member);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /projects/{id}/members/{memberId}:
 *   delete:
 *     tags:
 *       - Projects
 *     summary: Remove a member from a project
 *     description: Removes a member from a project. The project must belong to the authenticated user's organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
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
 *         description: Member removed successfully
 *       404:
 *         description: Project or membership not found
 */
projectRouter.delete("/:id/members/:memberId", async (req, res, next) => {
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

    const member = await prisma.projectMember.findFirst({
      where: { id: req.params.memberId, projectId: project.id },
      select: { id: true },
    });

    if (!member) {
      return next(AppError.notFound("Project member not found"));
    }

    await prisma.projectMember.delete({ where: { id: member.id } });

    return res.json({ success: true, message: "Member removed from project" });
  } catch (err) {
    return next(err);
  }
});


