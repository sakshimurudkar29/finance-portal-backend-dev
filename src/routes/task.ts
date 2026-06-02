import express from "express"
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { TaskPriority, TaskStatus } from "@prisma/client";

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



taskRouter.post("/create", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const input = createTaskSchema.parse(req.body);

    if (input.assignedToId) {
      const assignee = await prisma.user.findFirst({
        where: {
          id: input.assignedToId,
          organizationId,
        },
        select: { id: true },
      });

      if (!assignee) {
        return res.status(400).json({
          error: "Assignee not found in organization",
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

// GET /tasks/get-tasks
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

// GET /tasks/get-task/:id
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

// PATCH /tasks/update-task/:id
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

    return res.json(task);
  } catch (err) {
    return next(err);
  }
});
