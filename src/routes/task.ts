import express, { Request, Response, NextFunction } from "express";
import { TaskService } from "../services/task.service";
import { TaskActivityService } from "../services/taskActivity.service";
import {
  createTaskSchema,
  listTasksQuerySchema,
  updateTaskSchema,
  bulkUpdateTasksSchema,
  createCommentSchema,
  updateCommentSchema,
  listCommentsQuerySchema,
  createSubtaskSchema,
  updateSubtaskSchema,
  listSubtasksQuerySchema,
  createDependencySchema,
  listActivityQuerySchema,
  getMyTasksQuerySchema,
  assignmentEventsQuerySchema,
} from "../validators/task.validator";
import { TaskAssignmentEventService } from "../services/taskAssignmentEvent.service";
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
      input.workspaceId || workspaceHeader,
      user.role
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
      req.params.id || req.params.taskId,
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
      req.params.id || req.params.taskId,
      input,
      user.userId,
      input.workspaceId || workspaceHeader,
      user.role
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
      req.params.id || req.params.taskId,
      workspaceHeader,
      user.userId,
      user.role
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
      input.workspaceId || workspaceHeader,
      user.role
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for getting tasks assigned to authenticated user.
 */
async function handleGetMyTasks(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = getMyTasksQuerySchema.parse(req.query);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const result = await TaskService.getMyTasks(
      user.organizationId,
      user.userId,
      user.role,
      query,
      query.workspaceId || workspaceHeader
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

/**
 * Controller handler for querying task assignment events.
 */
async function handleGetAssignmentEvents(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = assignmentEventsQuerySchema.parse(req.query);
    const sinceDate = query.since ? new Date(query.since) : undefined;

    const events = await TaskAssignmentEventService.getRecentAssignmentEvents({
      organizationId: user.organizationId,
      since: sinceDate,
      limit: query.limit,
    });

    return res.status(200).json({ success: true, events });
  } catch (err) {
    return next(err);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// COMMENTS HANDLERS
// ────────────────────────────────────────────────────────────────────────────

async function handleCreateComment(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = createCommentSchema.parse(req.body);
    const comment = await TaskService.createComment(
      user.organizationId,
      req.params.taskId,
      user.userId,
      input
    );

    return res.status(201).json(comment);
  } catch (err) {
    return next(err);
  }
}

async function handleListComments(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = listCommentsQuerySchema.parse(req.query);
    const result = await TaskService.listComments(
      user.organizationId,
      req.params.taskId,
      query
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function handleGetCommentById(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const comment = await TaskService.getCommentById(
      user.organizationId,
      req.params.taskId,
      req.params.commentId
    );

    return res.status(200).json(comment);
  } catch (err) {
    return next(err);
  }
}

async function handleUpdateComment(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = updateCommentSchema.parse(req.body);
    const comment = await TaskService.updateComment(
      user.organizationId,
      req.params.taskId,
      req.params.commentId,
      user.userId,
      user.role,
      input
    );

    return res.status(200).json(comment);
  } catch (err) {
    return next(err);
  }
}

async function handleDeleteComment(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const result = await TaskService.deleteComment(
      user.organizationId,
      req.params.taskId,
      req.params.commentId,
      user.userId,
      user.role
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// SUBTASKS HANDLERS
// ────────────────────────────────────────────────────────────────────────────

async function handleCreateSubtask(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = createSubtaskSchema.parse(req.body);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const subtask = await TaskService.createSubtask(
      user.organizationId,
      req.params.taskId,
      input,
      user.userId,
      input.workspaceId || workspaceHeader
    );

    return res.status(201).json(subtask);
  } catch (err) {
    return next(err);
  }
}

async function handleListSubtasks(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = listSubtasksQuerySchema.parse(req.query);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const subtasks = await TaskService.listSubtasks(
      user.organizationId,
      req.params.taskId,
      query,
      user.userId,
      query.workspaceId || workspaceHeader
    );

    return res.status(200).json(subtasks);
  } catch (err) {
    return next(err);
  }
}

async function handleGetSubtaskById(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;
    const subtask = await TaskService.getSubtaskById(
      user.organizationId,
      req.params.taskId,
      req.params.subtaskId,
      workspaceHeader
    );

    return res.status(200).json(subtask);
  } catch (err) {
    return next(err);
  }
}

async function handleUpdateSubtask(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = updateSubtaskSchema.parse(req.body);
    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;

    const subtask = await TaskService.updateSubtask(
      user.organizationId,
      req.params.taskId,
      req.params.subtaskId,
      input,
      user.userId,
      input.workspaceId || workspaceHeader
    );

    return res.status(200).json(subtask);
  } catch (err) {
    return next(err);
  }
}

async function handleDeleteSubtask(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const workspaceHeader = (req.headers["x-workspace-id"] as string) || undefined;
    const result = await TaskService.deleteSubtask(
      user.organizationId,
      req.params.taskId,
      req.params.subtaskId,
      workspaceHeader,
      user.userId
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// DEPENDENCIES HANDLERS
// ────────────────────────────────────────────────────────────────────────────

async function handleCreateDependency(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const input = createDependencySchema.parse(req.body);
    const result = await TaskService.createDependency(
      user.organizationId,
      req.params.taskId,
      input,
      user.userId
    );

    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
}

async function handleListDependencies(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const result = await TaskService.listDependencies(
      user.organizationId,
      req.params.taskId
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

async function handleDeleteDependency(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const result = await TaskService.deleteDependency(
      user.organizationId,
      req.params.taskId,
      req.params.dependencyId,
      user.userId
    );

    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// ACTIVITY TIMELINE HANDLER
// ────────────────────────────────────────────────────────────────────────────

async function handleListActivities(req: Request, res: Response, next: NextFunction) {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = listActivityQuerySchema.parse(req.query);
    const result = await TaskActivityService.listActivities(
      user.organizationId,
      req.params.taskId,
      query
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
 *               parentTaskId:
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
 *       - in: query
 *         name: parentTaskId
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
 * /tasks/my-tasks:
 *   get:
 *     tags: [Tasks]
 *     summary: Get tasks assigned to current user
 *     description: Returns paginated tasks assigned to the authenticated user within their organization and permitted projects.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *       - in: query
 *         name: priority
 *         schema:
 *           type: string
 *       - in: query
 *         name: projectId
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
 *         description: List of tasks assigned to the user
 *       401:
 *         description: Unauthorized
 */
taskRouter.get("/my-tasks", handleGetMyTasks);

/**
 * @openapi
 * /tasks/assignment-events:
 *   get:
 *     tags: [Tasks]
 *     summary: Query recent task assignment events
 *     description: Query recent assignment and reassignment events within the organization for short polling.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: since
 *         schema:
 *           type: string
 *           format: date-time
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *     responses:
 *       200:
 *         description: List of assignment events
 *       401:
 *         description: Unauthorized
 */
taskRouter.get("/assignment-events", handleGetAssignmentEvents);

/**
 * Bulk update alias under /tasks/bulk-update
 */
taskRouter.post("/bulk-update", handleBulkUpdateTasks);

// ────────────────────────────────────────────────────────────────────────────
// Task Comments Endpoints
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /tasks/{taskId}/comments:
 *   post:
 *     tags: [Tasks]
 *     summary: Add a comment to a task
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [content]
 *             properties:
 *               content:
 *                 type: string
 *                 example: "Reviewed requirements with client."
 *     responses:
 *       201:
 *         description: Comment created successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Task not found
 */
taskRouter.post("/:taskId/comments", handleCreateComment);

/**
 * @openapi
 * /tasks/{taskId}/comments:
 *   get:
 *     tags: [Tasks]
 *     summary: List comments for a task
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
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
 *         description: List of comments with pagination
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Task not found
 */
taskRouter.get("/:taskId/comments", handleListComments);

/**
 * @openapi
 * /tasks/{taskId}/comments/{commentId}:
 *   get:
 *     tags: [Tasks]
 *     summary: Get a specific comment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: commentId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Comment details
 *       404:
 *         description: Comment not found
 */
taskRouter.get("/:taskId/comments/:commentId", handleGetCommentById);

/**
 * @openapi
 * /tasks/{taskId}/comments/{commentId}:
 *   patch:
 *     tags: [Tasks]
 *     summary: Update a task comment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: commentId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [content]
 *             properties:
 *               content:
 *                 type: string
 *                 example: "Updated comment notes."
 *     responses:
 *       200:
 *         description: Comment updated
 *       403:
 *         description: Forbidden (not comment author or admin)
 *       404:
 *         description: Comment not found
 */
taskRouter.patch("/:taskId/comments/:commentId", handleUpdateComment);

/**
 * @openapi
 * /tasks/{taskId}/comments/{commentId}:
 *   delete:
 *     tags: [Tasks]
 *     summary: Delete a task comment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: commentId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Comment deleted
 *       403:
 *         description: Forbidden (not comment author or admin)
 *       404:
 *         description: Comment not found
 */
taskRouter.delete("/:taskId/comments/:commentId", handleDeleteComment);

// ────────────────────────────────────────────────────────────────────────────
// Subtasks Endpoints
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /tasks/{taskId}/subtasks:
 *   post:
 *     tags: [Tasks]
 *     summary: Create a subtask under a parent task
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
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
 *                 example: "Draft slide deck"
 *               description:
 *                 type: string
 *               priority:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH]
 *               status:
 *                 type: string
 *                 enum: [TODO, IN_PROGRESS, DONE]
 *               assignedToId:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       201:
 *         description: Subtask created
 *       400:
 *         description: Validation error
 *       404:
 *         description: Parent task not found
 */
taskRouter.post("/:taskId/subtasks", handleCreateSubtask);

/**
 * @openapi
 * /tasks/{taskId}/subtasks:
 *   get:
 *     tags: [Tasks]
 *     summary: List subtasks of a parent task
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of subtasks
 *       404:
 *         description: Parent task not found
 */
taskRouter.get("/:taskId/subtasks", handleListSubtasks);

/**
 * @openapi
 * /tasks/{taskId}/subtasks/{subtaskId}:
 *   get:
 *     tags: [Tasks]
 *     summary: Get a subtask by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: subtaskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Subtask details
 *       404:
 *         description: Subtask not found
 */
taskRouter.get("/:taskId/subtasks/:subtaskId", handleGetSubtaskById);

/**
 * @openapi
 * /tasks/{taskId}/subtasks/{subtaskId}:
 *   patch:
 *     tags: [Tasks]
 *     summary: Update a subtask
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: subtaskId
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
 *               status:
 *                 type: string
 *                 enum: [TODO, IN_PROGRESS, DONE]
 *               priority:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH]
 *     responses:
 *       200:
 *         description: Subtask updated
 *       404:
 *         description: Subtask not found
 */
taskRouter.patch("/:taskId/subtasks/:subtaskId", handleUpdateSubtask);

/**
 * @openapi
 * /tasks/{taskId}/subtasks/{subtaskId}:
 *   delete:
 *     tags: [Tasks]
 *     summary: Delete a subtask
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: subtaskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Subtask deleted
 *       404:
 *         description: Subtask not found
 */
taskRouter.delete("/:taskId/subtasks/:subtaskId", handleDeleteSubtask);

// ────────────────────────────────────────────────────────────────────────────
// Dependencies Endpoints
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /tasks/{taskId}/dependencies:
 *   post:
 *     tags: [Tasks]
 *     summary: Add a dependency relationship (taskId depends on dependencyId)
 *     description: Enforces server-side cycle detection and tenant scoping.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [dependencyId]
 *             properties:
 *               dependencyId:
 *                 type: string
 *                 example: "task_target_123"
 *     responses:
 *       201:
 *         description: Dependency created successfully
 *       400:
 *         description: Validation error, self-dependency, duplicate, or circular cycle detected
 *       404:
 *         description: Task not found
 */
taskRouter.post("/:taskId/dependencies", handleCreateDependency);

/**
 * @openapi
 * /tasks/{taskId}/dependencies:
 *   get:
 *     tags: [Tasks]
 *     summary: List dependencies for a task
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Task dependencies (dependsOn and dependedOnBy)
 *       404:
 *         description: Task not found
 */
taskRouter.get("/:taskId/dependencies", handleListDependencies);

/**
 * @openapi
 * /tasks/{taskId}/dependencies/{dependencyId}:
 *   delete:
 *     tags: [Tasks]
 *     summary: Remove a dependency relationship
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: dependencyId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Dependency removed successfully
 *       404:
 *         description: Dependency not found
 */
taskRouter.delete("/:taskId/dependencies/:dependencyId", handleDeleteDependency);

// ────────────────────────────────────────────────────────────────────────────
// Activity Timeline Endpoint
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /tasks/{taskId}/activity:
 *   get:
 *     tags: [Tasks]
 *     summary: Get task activity timeline
 *     description: Returns paginated timeline of activities for the specified task, sorted newest first.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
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
 *         description: Paginated activity timeline
 *       404:
 *         description: Task not found
 */
taskRouter.get("/:taskId/activity", handleListActivities);

// ────────────────────────────────────────────────────────────────────────────
// Single Task Routes
// ────────────────────────────────────────────────────────────────────────────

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
 *               parentTaskId:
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

