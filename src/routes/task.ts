import express from "express"
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { TaskPriority, TaskStatus, AutomationTrigger } from "@prisma/client";
import { runAutomation } from "../services/automation.service";


export const taskRouter = express.Router();


const createTaskSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional().nullable(),
  assignedToId: z.string().optional().nullable(),
  dueDate: z.string().datetime().optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  leadId: z.string().optional().nullable(),
  dealId: z.string().optional().nullable(),
  projectId: z.string().optional().nullable(),

});

const listTaskSchema = z.object({
  assignedToId: z.string().optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  dueDate: z.string().optional(),
});

const updateTaskSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  dueDate: z.string().optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  status: z.nativeEnum(TaskStatus).optional(),
});


/**
 * @openapi
 * /tasks/create:
 *   post:
 *     tags: [Tasks]
 *     summary: Create a new task
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title]
 *             properties:
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *                 nullable: true
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *               priority:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH]
 *               status:
 *                 type: string
 *                 enum: [TODO, IN_PROGRESS, DONE]
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               dealId:
 *                 type: string
 *                 nullable: true
 *               projectId:
 *                 type: string
 *                 nullable: true
 *     responses:
 *       201:
 *         description: Task created
 *       400:
 *         description: Invalid input
 */

taskRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const input = createTaskSchema.parse(req.body);

    if (input.assignedToId) {
      const assignee = await prisma.user.findUnique({
        where: {
          id: input.assignedToId,
        },
        select: {
          id: true,
          organizationId: true,
        },
      });

      if (!assignee) {
        return res.status(400).json({
          error: "Assignee does not exist",
        });
      }

      if (assignee.organizationId !== organizationId) {
        return res.status(400).json({
          error: "Assignee belongs to a different organization",
        });
      }
    }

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
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    return res.status(201).json(task);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /tasks/get-tasks:
 *   get:
 *     tags: [Tasks]
 *     summary: Get all tasks
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: assignedToId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [TODO, IN_PROGRESS, DONE]
 *       - in: query
 *         name: dueDate
 *         schema:
 *           type: string
 *           format: date-time
 *     responses:
 *       200:
 *         description: List of tasks
 */


taskRouter.get("/get-tasks", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const input = listTaskSchema.parse(req.query);

    const tasks = await prisma.task.findMany({
      where: {
        organizationId,
        ...(input.assignedToId && { assignedToId: input.assignedToId }),
        ...(input.status && { status: input.status }),
        ...(input.dueDate && {
          dueDate: {
            gte: new Date(input.dueDate),
          },
        }),
      },
      include: {
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(tasks);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /tasks/get-task/{id}:
 *   get:
 *     tags: [Tasks]
 *     summary: Get task by id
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
 *         description: Task details
 *       404:
 *         description: Task not found
 */


taskRouter.get("/get-task/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const task = await prisma.task.findFirst({
      where: {
        id: req.params.id,
        organizationId,
      },
      include: {
        assignedTo: true,
      },
    });

    if (!task) {
      return res.status(404).json({ error: "Task not found" });
    }

    return res.json(task);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /tasks/update-task/{id}:
 *   patch:
 *     tags: [Tasks]
 *     summary: Update task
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
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *                 nullable: true
 *               assignedToId:
 *                 type: string
 *                 nullable: true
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
 *       200:
 *         description: Task updated
 *       404:
 *         description: Task not found
 */


taskRouter.patch("/update-task/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const input = updateTaskSchema.parse(req.body);

    const existingTask = await prisma.task.findFirst({
      where: {
        id: req.params.id,
        organizationId,
      },
    });

    if (!existingTask) {
      return res.status(404).json({ error: "Task not found" });
    }

    const task = await prisma.task.update({
      where: {
        id: existingTask.id,
      },
      data: {
        ...input,
        dueDate: input.dueDate ? new Date(input.dueDate) : undefined,
      },
      include: {
        assignedTo: true,
      },
    });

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

    return res.json(task);
  } catch (err) {
    return next(err);
  }
});
