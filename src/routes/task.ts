import express, { Request, Response, NextFunction } from "express";
import { TaskService } from "../services/task.service";
import {
  createTaskSchema,
  listTasksQuerySchema,
  updateTaskSchema,
  bulkUpdateTasksSchema,
} from "../validators/task.validator";
import { AppError } from "../shared/error";

export const taskRouter = express.Router();

/**
 * Controller handler for creating a task.
 */
async function handleCreateTask(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = createTaskSchema.parse(req.body);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const task = await TaskService.createTask(
      user.organizationId,
      input,
      user.userId,
      input.workspaceId || workspaceHeader
    );

    return res.status(201).json(task);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for listing tasks.
 */
async function handleListTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = listTasksQuerySchema.parse(req.query);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const tasks = await TaskService.listTasks(
      user.organizationId,
      query,
      user.userId,
      query.workspaceId || workspaceHeader
    );

    return res.status(200).json(tasks);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for getting a single task.
 */
async function handleGetTaskById(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;
    const task = await TaskService.getTaskById(
      user.organizationId,
      req.params.id,
      workspaceHeader
    );

    return res.status(200).json(task);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for updating a single task.
 */
async function handleUpdateTask(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = updateTaskSchema.parse(req.body);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const task = await TaskService.updateTask(
      user.organizationId,
      req.params.id,
      input,
      user.userId,
      input.workspaceId || workspaceHeader
    );

    return res.status(200).json(task);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for deleting a single task.
 */
async function handleDeleteTask(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;
    const result = await TaskService.deleteTask(
      user.organizationId,
      req.params.id,
      workspaceHeader
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for bulk updating tasks.
 */
async function handleBulkUpdateTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = bulkUpdateTasksSchema.parse(req.body);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const result = await TaskService.bulkUpdateTasks(
      user.organizationId,
      input,
      user.userId,
      input.workspaceId || workspaceHeader
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// OpenAPI Routes Documentation & Handlers
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /tasks:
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
 *                 example: "Follow up with client"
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
 *                 default: MEDIUM
 *               status:
 *                 type: string
 *                 enum: [TODO, IN_PROGRESS, DONE]
 *                 default: TODO
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               dealId:
 *                 type: string
 *                 nullable: true
 *               projectId:
 *                 type: string
 *                 nullable: true
 *               reminderMinutes:
 *                 type: integer
 *               reminderType:
 *                 type: string
 *                 enum: [EMAIL, SMS, PUSH]
 *               dependsOnIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       201:
 *         description: Task created successfully
 *       400:
 *         description: Validation error or invalid relation IDs
 *       401:
 *         description: Unauthorized
 */
taskRouter.post("/", handleCreateTask);
taskRouter.post("/create", handleCreateTask);

/**
 * @openapi
 * /tasks:
 *   get:
 *     tags: [Tasks]
 *     summary: List tasks for the authenticated organization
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
 *         name: priority
 *         schema:
 *           type: string
 *           enum: [LOW, MEDIUM, HIGH]
 *       - in: query
 *         name: dueDate
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of tasks
 *       401:
 *         description: Unauthorized
 */
taskRouter.get("/", handleListTasks);
taskRouter.get("/get-tasks", handleListTasks);

/**
 * @openapi
 * /tasks/{id}:
 *   get:
 *     tags: [Tasks]
 *     summary: Get task by ID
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
taskRouter.get("/:id", handleGetTaskById);
taskRouter.get("/get-task/:id", handleGetTaskById);

/**
 * @openapi
 * /tasks/{id}:
 *   patch:
 *     tags: [Tasks]
 *     summary: Update single task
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
 *       200:
 *         description: Task updated successfully
 *       400:
 *         description: Validation error
 *       404:
 *         description: Task not found
 */
taskRouter.patch("/:id", handleUpdateTask);
taskRouter.patch("/update-task/:id", handleUpdateTask);

/**
 * @openapi
 * /tasks/{id}:
 *   delete:
 *     tags: [Tasks]
 *     summary: Delete a task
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
 *         description: Task deleted
 *       404:
 *         description: Task not found
 */
taskRouter.delete("/:id", handleDeleteTask);
taskRouter.delete("/delete-task/:id", handleDeleteTask);

/**
 * Bulk update alias under /tasks/bulk-update
 */
taskRouter.post("/bulk-update", handleBulkUpdateTasks);
