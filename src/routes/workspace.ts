import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { workspacePageService } from "../services/workspace/WorkspacePageService";
import { AppError } from "../shared/error";
import { requireAuth } from "../middleware/auth";
import { TaskService } from "../services/task.service";
import {
  bulkUpdateTasksSchema,
  getMyTasksQuerySchema,
  assignmentEventsQuerySchema,
} from "../validators/task.validator";
import { AuditEventService } from "../services/auditEvent.service";
import { CentralizedPermissionService } from "../services/permission/centralizedPermission.service";
import { TaskAssignmentEventService } from "../services/taskAssignmentEvent.service";
import { workspaceBlockService } from "../services/workspace/WorkspaceBlockService";
import { workspaceDatabaseService } from "../services/workspace/WorkspaceDatabaseService";
import { workspaceImportService } from "../services/workspace/WorkspaceImportService";
import { workspaceSearchService } from "../services/workspace/WorkspaceSearchService";
import { workspaceAssignmentService } from "../services/workspace/WorkspaceAssignmentService";
import { assignPageAsTaskSchema, reassignTaskSchema, bulkAssignTasksSchema, importTasksFromCsvSchema } from "../validators/workspaceAssignment.validator";
import { WorkspaceBlockType, DatabasePropertyType, DatabaseViewType } from "@prisma/client";

export const workspaceRouter = Router();

// ---------------------------------------------------------------------------
// Validation schemas
// ---------------------------------------------------------------------------

const createPageSchema = z.object({
  title: z.string().min(1, "Title is required").max(500),
  icon: z.string().max(100).optional(),
  coverImage: z.string().url("Must be a valid URL").optional(),
  parentId: z.string().cuid("Invalid parent page ID").optional(),
});

const updatePageSchema = z.object({
  title: z.string().min(1, "Title is required").max(500).optional(),
  icon: z.string().max(100).optional().nullable(),
  coverImage: z.string().url("Must be a valid URL").optional().nullable(),
  parentId: z.string().cuid("Invalid parent page ID").optional().nullable(),
});

const pageIdParamSchema = z.object({
  id: z.string().cuid("Invalid page ID"),
});

const treeQuerySchema = z.object({
  maxDepth: z.coerce.number().int().min(1).max(10).optional(),
});

const createBlockSchema = z.object({
  type: z.nativeEnum(WorkspaceBlockType),
  content: z.any().optional(),
  position: z.number().optional(),
  parentBlockId: z.string().cuid("Invalid parent block ID").optional(),
});

const updateBlockSchema = z.object({
  type: z.nativeEnum(WorkspaceBlockType).optional(),
  content: z.any().optional(),
});

const reorderBlocksSchema = z.object({
  updates: z.array(z.object({
    id: z.string().cuid(),
    position: z.number(),
  })),
});

// Day 3 — Database CRUD schemas
const createDatabaseSchema = z.object({
  name: z.string().min(1, "Name is required").max(100),
});

const addPropertySchema = z.object({
  name: z.string().min(1, "Name is required"),
  type: z.nativeEnum(DatabasePropertyType),
  options: z.any().optional(),
});

const createRowSchema = z.object({
  data: z.any(),
});

const updateRowSchema = z.object({
  data: z.any(),
});

// Day 4 — Import schemas
const databaseIdParamSchema = z.object({
  databaseId: z.string().cuid("Invalid database ID"),
});

const importPreviewSchema = z.object({
  data: z.array(z.any()).min(1, "Data array must not be empty"),
});

const importCommitSchema = z.object({
  schema: z.record(z.nativeEnum(DatabasePropertyType)),
  rows: z.array(z.any()),
});

const pageImportSchema = z.object({
  content: z.string().min(1, "Content must not be empty"),
  format: z.enum(["markdown", "html", "text", "csv"]).default("text"),
});

const translatePageSchema = z.object({
  targetLanguage: z.string().min(2, "Target language is required"),
});

// Day 2 — Page Settings, Analytics, Comments
const updateSettingsSchema = z.object({
  settings: z.any().optional(),
  isLocked: z.boolean().optional(),
});

const analyticsEventSchema = z.object({
  eventType: z.string().min(1),
});

const createCommentSchema = z.object({
  content: z.string().min(1, "Content is required"),
  blockId: z.string().cuid("Invalid block ID").optional().nullable(),
});

const updateCommentSchema = z.object({
  content: z.string().min(1).optional(),
  resolvedAt: z.union([z.string().datetime(), z.null()]).optional(),
});

const commentIdParamSchema = z.object({
  commentId: z.string().cuid("Invalid comment ID"),
});

const revisionIdParamSchema = z.object({
  revisionId: z.string().cuid("Invalid revision ID"),
});

// Day 5 — Global Search schema
const searchQuerySchema = z.object({
  q: z.string().min(1, "Search query is required").max(500),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * @openapi
 * /workspace/pages:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Create a new workspace page
 *     description: |
 *       Creates a new page within the authenticated user's organization.
 *       Optionally nest under an existing page by supplying `parentId`.
 *     security:
 *       - bearerAuth: []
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
 *                 example: "Sprint 42 Planning"
 *               icon:
 *                 type: string
 *                 example: "📋"
 *               coverImage:
 *                 type: string
 *                 format: uri
 *                 example: "https://images.unsplash.com/photo-sprint42"
 *               parentId:
 *                 type: string
 *                 description: CUID of the parent page for nesting
 *                 example: "clxyz1234abcd"
 *     responses:
 *       201:
 *         description: Page created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/WorkspacePage'
 *       400:
 *         description: Validation error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Parent page not found
 */
workspaceRouter.post("/pages", requireAuth, async (req, res, next) => {
  try {
    if (!req.user) {
      throw AppError.unauthorized("Missing Bearer token");
    }

    console.log("Incoming Payload:", req.body, "User:", req.user);
    const body = createPageSchema.parse(req.body);
    
    const organizationId = req.user.organizationId;
    const createdById = req.user.userId;

    if (!organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }

    const page = await workspacePageService.createPage(
      body,
      organizationId,
      createdById,
    );
    res.status(201).json({ success: true, data: page });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/tree:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get the organizational page tree
 *     description: |
 *       Returns all root-level pages with nested children up to `maxDepth`
 *       levels (default 3, max 10). Archived pages are excluded.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: maxDepth
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 10
 *           default: 3
 *         description: Maximum nesting depth to return
 *     responses:
 *       200:
 *         description: Page tree retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/WorkspacePageTreeNode'
 *       401:
 *         description: Unauthorized
 */
workspaceRouter.get("/pages/tree", async (req, res, next) => {
  try {
    const { maxDepth } = treeQuerySchema.parse(req.query);
    const tree = await workspacePageService.getPageTree(
      req.user!.organizationId!,
      maxDepth,
    );
    res.json({ success: true, data: tree });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/trash:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get all archived workspace pages
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.get("/pages/trash", requireAuth, async (req, res, next) => {
  try {
    const trash = await workspacePageService.getTrash(
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: trash });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get a workspace page by ID
 *     description: |
 *       Retrieves a single page including its content blocks (ordered by
 *       position), immediate child pages, embedded database, and creator info.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: CUID of the page
 *     responses:
 *       200:
 *         description: Page retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   $ref: '#/components/schemas/WorkspacePage'
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Page not found
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
workspaceRouter.get("/pages/:id", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const page = await workspacePageService.getPageById(
      id,
      req.user!.organizationId!,
    );
    res.json({ success: true, data: page });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/assignable-scopes:
 *   get:
 *     tags:
 *       - Workspace Assignment
 *     summary: Get assignable departments and members for the current organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of assignable departments and members scoped to the organization
 */
workspaceRouter.get("/assignable-scopes", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const scopes = await workspaceAssignmentService.getAssignableScopes(
      req.user.organizationId,
      req.user
    );
    res.json({ success: true, data: scopes });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/assign-as-task:
 *   post:
 *     tags:
 *       - Workspace Assignment
 *     summary: Assign a Workspace Page as a Task from the page three-dot menu
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The Workspace Page ID to assign as a task
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - assigneeType
 *             properties:
 *               assigneeType:
 *                 type: string
 *                 enum: [DEPARTMENT, USER]
 *               targetDepartment:
 *                 type: string
 *               targetUserId:
 *                 type: string
 *               title:
 *                 type: string
 *               description:
 *                 type: string
 *               dueDate:
 *                 type: string
 *                 format: date-time
 *               priority:
 *                 type: string
 *                 enum: [LOW, MEDIUM, HIGH, URGENT]
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Task successfully created from page
 *       400:
 *         description: Bad request (validation failure)
 *       403:
 *         description: Forbidden (insufficient RBAC permissions)
 *       404:
 *         description: Page or target not found in organization
 */
workspaceRouter.post("/pages/:id/assign-as-task", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const { id } = pageIdParamSchema.parse(req.params);
    const body = assignPageAsTaskSchema.parse(req.body);

    const result = await workspaceAssignmentService.assignPageAsTask(
      {
        ...body,
        pageId: id,
      },
      req.user
    );

    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/{id}/reassign:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Reassign an existing task preserving assignment history
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/tasks/:id/reassign", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const taskId = req.params.id;
    const body = reassignTaskSchema.parse(req.body);

    const result = await workspaceAssignmentService.reassignTask(
      {
        ...body,
        taskId,
      },
      req.user
    );

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/bulk-assign:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Bulk assign tasks using unified assignment engine
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/tasks/bulk-assign", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const body = bulkAssignTasksSchema.parse(req.body);
    const result = await workspaceAssignmentService.bulkAssignTasks(body, req.user);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/import-csv:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Import CSV task rows through assignment service enforcing RBAC
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/tasks/import-csv", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const body = importTasksFromCsvSchema.parse(req.body);
    const result = await workspaceAssignmentService.importTasksFromCsv(body, req.user);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/bulk-update:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Bulk update selected tasks (1 to 20 tasks) in a single request with per-task reporting
 *     description: |
 *       Allows updating status, priority, assignee, due dates or related fields across multiple
 *       selected tasks in one single API request. Validates organization ownership, workspace context,
 *       and permissions server-side. Reports individual success/failure per requested task.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - taskIds
 *             properties:
 *               taskIds:
 *                 type: array
 *                 items:
 *                   type: string
 *                 minItems: 1
 *                 maxItems: 20
 *                 example: ["task-1", "task-2", "task-3"]
 *               update:
 *                 type: object
 *                 properties:
 *                   status:
 *                     type: string
 *                     enum: [TODO, IN_PROGRESS, DONE]
 *                   priority:
 *                     type: string
 *                     enum: [LOW, MEDIUM, HIGH]
 *                   assignedToId:
 *                     type: string
 *                     nullable: true
 *                   dueDate:
 *                     type: string
 *                     format: date-time
 *               workspaceId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Bulk update summary with per-task results
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     totalRequested:
 *                       type: integer
 *                       example: 3
 *                     totalUpdated:
 *                       type: integer
 *                       example: 2
 *                     totalFailed:
 *                       type: integer
 *                       example: 1
 *                     results:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           taskId:
 *                             type: string
 *                             example: "task-1"
 *                           success:
 *                             type: boolean
 *                             example: true
 *                           error:
 *                             type: string
 *                             nullable: true
 *                             example: "Task does not belong to this organization or does not exist"
 *       400:
 *         description: Validation error or invalid task IDs
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Workspace mismatch or forbidden
 */
workspaceRouter.post("/tasks/bulk-update", async (req, res, next) => {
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
});

/**
 * @openapi
 * /workspace/my-tasks:
 *   get:
 *     tags:
 *       - Workspace Tasks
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
workspaceRouter.get("/my-tasks", async (req, res, next) => {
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
});

/**
 * @openapi
 * /workspace/tasks/assignment-events:
 *   get:
 *     tags:
 *       - Workspace Tasks
 *     summary: Query recent task assignment events
 *     description: Query recent assignment and reassignment events within the organization for short polling.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: since
 *         schema:
 *           type: string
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
workspaceRouter.get("/tasks/assignment-events", async (req, res, next) => {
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
});

/**
 * @openapi
 * /workspace/pages/{pageId}/blocks:
 *   post:
 *     tags:
 *       - Workspace Blocks
 *     summary: Create a block
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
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
 *               - type
 *             properties:
 *               type:
 *                 type: string
 *               content:
 *                 type: object
 *               position:
 *                 type: number
 *               parentBlockId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Created
 */
workspaceRouter.post("/pages/:pageId/blocks", async (req, res, next) => {
  try {
    const pageId = req.params.pageId;
    const body = createBlockSchema.parse(req.body);
    const block = await workspaceBlockService.createBlock(
      { ...body, pageId },
      req.user!.organizationId!
    );
    res.status(201).json({ success: true, data: block });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{pageId}/blocks/reorder:
 *   patch:
 *     tags:
 *       - Workspace Blocks
 *     summary: Reorder blocks
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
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
 *               - updates
 *             properties:
 *               updates:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     position:
 *                       type: number
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.patch("/pages/:pageId/blocks/reorder", async (req, res, next) => {
  try {
    const pageId = req.params.pageId;
    const body = reorderBlocksSchema.parse(req.body);
    const result = await workspaceBlockService.reorderBlocks(
      pageId,
      body.updates,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{pageId}/blocks/{blockId}:
 *   patch:
 *     tags:
 *       - Workspace Blocks
 *     summary: Update a block
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: blockId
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
 *               type:
 *                 type: string
 *               content:
 *                 type: object
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.patch("/pages/:pageId/blocks/:blockId", async (req, res, next) => {
  try {
    const blockId = req.params.blockId;
    const body = updateBlockSchema.parse(req.body);
    const block = await workspaceBlockService.updateBlock(
      blockId,
      body,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: block });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{pageId}/blocks/{blockId}:
 *   delete:
 *     tags:
 *       - Workspace Blocks
 *     summary: Delete a block
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: blockId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.delete("/pages/:pageId/blocks/:blockId", async (req, res, next) => {
  try {
    const blockId = req.params.blockId;
    const result = await workspaceBlockService.deleteBlock(
      blockId,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Day 2 — Settings, Revisions, Analytics, Comments
// ---------------------------------------------------------------------------

/**
 * @openapi
 * /workspace/pages/{id}/settings:
 *   patch:
 *     tags:
 *       - Workspace
 *     summary: Update page settings and lock status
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
 *         description: OK
 */
workspaceRouter.patch("/pages/:id/settings", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const body = updateSettingsSchema.parse(req.body);
    const page = await workspacePageService.updateSettings(
      id,
      body,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: page });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/analytics:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Record an analytics event for a page
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Created
 */
workspaceRouter.post("/pages/:id/analytics", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const body = analyticsEventSchema.parse(req.body);
    const { workspaceAnalyticsService } = await import("../services/workspace/WorkspaceAnalyticsService");
    const result = await workspaceAnalyticsService.recordEvent(
      id,
      req.user!.userId,
      req.user!.organizationId!,
      body.eventType
    );
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/analytics:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get aggregated analytics for a page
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
 *         description: OK
 */
workspaceRouter.get("/pages/:id/analytics", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const { workspaceAnalyticsService } = await import("../services/workspace/WorkspaceAnalyticsService");
    const result = await workspaceAnalyticsService.getAnalytics(
      id,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/revisions:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get all revisions for a page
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
 *         description: OK
 */
workspaceRouter.get("/pages/:id/revisions", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const { workspaceRevisionService } = await import("../services/workspace/WorkspaceRevisionService");
    const result = await workspaceRevisionService.getRevisions(
      id,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/restore-revision:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Restore a page from a revision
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
 *         description: OK
 */
workspaceRouter.post("/pages/:id/restore-revision", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const body = revisionIdParamSchema.parse(req.body); // e.g. { revisionId: "..." }
    const { workspaceRevisionService } = await import("../services/workspace/WorkspaceRevisionService");
    const result = await workspaceRevisionService.restoreRevision(
      id,
      body.revisionId,
      req.user!.userId,
      req.user!.organizationId!
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/comments:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Create a comment on a page or block
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       201:
 *         description: Created
 */
workspaceRouter.post("/pages/:id/comments", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const body = createCommentSchema.parse(req.body);
    const { workspaceCommentService } = await import("../services/workspace/WorkspaceCommentService");
    const result = await workspaceCommentService.createComment(
      id,
      body.blockId,
      body.content,
      req.user!.userId,
      req.user!.organizationId!
    );
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/comments:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get comments for a page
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
 *         description: OK
 */
workspaceRouter.get("/pages/:id/comments", async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const { workspaceCommentService } = await import("../services/workspace/WorkspaceCommentService");
    const result = await workspaceCommentService.getComments(
      id,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/comments/{commentId}:
 *   patch:
 *     tags:
 *       - Workspace
 *     summary: Update a comment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: commentId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.patch("/comments/:commentId", async (req, res, next) => {
  try {
    const { commentId } = commentIdParamSchema.parse(req.params);
    const body = updateCommentSchema.parse(req.body);
    const { workspaceCommentService } = await import("../services/workspace/WorkspaceCommentService");
    const result = await workspaceCommentService.updateComment(
      commentId,
      body,
      req.user!.userId,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/comments/{commentId}:
 *   delete:
 *     tags:
 *       - Workspace
 *     summary: Delete a comment
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: commentId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.delete("/comments/:commentId", async (req, res, next) => {
  try {
    const { commentId } = commentIdParamSchema.parse(req.params);
    const { workspaceCommentService } = await import("../services/workspace/WorkspaceCommentService");
    const result = await workspaceCommentService.deleteComment(
      commentId,
      req.user!.userId,
      req.user!.organizationId!
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Day 3 — Database CRUD Routes
// ---------------------------------------------------------------------------

/**
 * @openapi
 * /workspace/pages/{pageId}/database:
 *   post:
 *     tags:
 *       - Workspace Database
 *     summary: Create an inline database
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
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
 *               - name
 *             properties:
 *               name:
 *                 type: string
 *     responses:
 *       201:
 *         description: Created
 */
workspaceRouter.post("/pages/:pageId/database", async (req, res, next) => {
  try {
    const pageId = req.params.pageId;
    const body = createDatabaseSchema.parse(req.body);
    const db = await workspaceDatabaseService.createDatabase(
      pageId,
      body.name,
      req.user!.organizationId!
    );
    res.status(201).json({ success: true, data: db });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{pageId}/database:
 *   get:
 *     tags:
 *       - Workspace Database
 *     summary: Get database by pageId
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pageId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.get("/pages/:pageId/database", async (req, res, next) => {
  try {
    const pageId = req.params.pageId;
    const db = await workspaceDatabaseService.getDatabaseByPageId(
      pageId,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: db });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/databases/{databaseId}/properties:
 *   post:
 *     tags:
 *       - Workspace Database
 *     summary: Add a column property
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: databaseId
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
 *               - name
 *               - type
 *             properties:
 *               name:
 *                 type: string
 *               type:
 *                 type: string
 *               options:
 *                 type: object
 *     responses:
 *       201:
 *         description: Created
 */
workspaceRouter.post("/databases/:databaseId/properties", async (req, res, next) => {
  try {
    const databaseId = req.params.databaseId;
    const body = addPropertySchema.parse(req.body);
    const property = await workspaceDatabaseService.addProperty(
      databaseId,
      body.name,
      body.type,
      body.options,
      req.user!.organizationId!
    );
    res.status(201).json({ success: true, data: property });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/databases/{databaseId}/rows:
 *   post:
 *     tags:
 *       - Workspace Database
 *     summary: Create a database row
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: databaseId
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
 *               data:
 *                 type: object
 *     responses:
 *       201:
 *         description: Created
 */
workspaceRouter.post("/databases/:databaseId/rows", async (req, res, next) => {
  try {
    const databaseId = req.params.databaseId;
    const body = createRowSchema.parse(req.body);
    const row = await workspaceDatabaseService.createRow(
      databaseId,
      body.data,
      req.user!.organizationId!
    );
    res.status(201).json({ success: true, data: row });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/databases/rows/{rowId}:
 *   patch:
 *     tags:
 *       - Workspace Database
 *     summary: Update row cell values
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: rowId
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
 *               data:
 *                 type: object
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.patch("/databases/rows/:rowId", async (req, res, next) => {
  try {
    const rowId = req.params.rowId;
    const body = updateRowSchema.parse(req.body);
    const row = await workspaceDatabaseService.updateRow(
      rowId,
      body.data,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: row });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/databases/rows/{rowId}:
 *   delete:
 *     tags:
 *       - Workspace Database
 *     summary: Delete a row
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: rowId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: OK
 */
workspaceRouter.delete("/databases/rows/:rowId", async (req, res, next) => {
  try {
    const rowId = req.params.rowId;
    const result = await workspaceDatabaseService.deleteRow(
      rowId,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Day 4 — Import Preview & Commit Routes
// ---------------------------------------------------------------------------

/**
 * @openapi
 * /workspace/databases/{databaseId}/import/preview:
 *   post:
 *     tags:
 *       - Workspace Databases
 *     summary: Preview an import to infer schema
 *     description: |
 *       Reads the first 5 rows of the provided JSON array to infer column types.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: databaseId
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
 *               - data
 *             properties:
 *               data:
 *                 type: array
 *                 items:
 *                   type: object
 *                 description: JSON array of objects representing rows
 *     responses:
 *       200:
 *         description: Schema inferred successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 */
/**
 * @openapi
 * /workspace/pages/{id}/import/preview:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Preview page content import
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/pages/:id/import/preview", requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const { id } = pageIdParamSchema.parse(req.params);
    const { content, format } = pageImportSchema.parse(req.body);

    // Basic permissions check
    const canEdit = await CentralizedPermissionService.canEdit({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
      targetId: id
    });
    if (!canEdit) {
      return next(AppError.forbidden("You do not have permission to edit this page"));
    }

    const result = await workspaceImportService.previewPageImport(content, format);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/import/commit:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Commit page content import
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/pages/:id/import/commit", requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const { id } = pageIdParamSchema.parse(req.params);
    const { content, format } = pageImportSchema.parse(req.body);

    const canEdit = await CentralizedPermissionService.canEdit({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
      targetId: id
    });
    if (!canEdit) {
      return next(AppError.forbidden("You do not have permission to edit this page"));
    }

    const result = await workspaceImportService.commitPageImport(id, user.organizationId, content, format);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/content:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get serialized page content
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.get("/pages/:id/content", requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const { id } = pageIdParamSchema.parse(req.params);

    const canView = await CentralizedPermissionService.canView({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
      targetId: id
    });
    if (!canView) {
      return next(AppError.forbidden("You do not have permission to view this page"));
    }

    const result = await workspacePageService.serializePageContent(id, user.organizationId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/ai-context:
 *   get:
 *     tags:
 *       - Workspace
 *     summary: Get AI-ready page context
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.get("/pages/:id/ai-context", requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const { id } = pageIdParamSchema.parse(req.params);

    const canView = await CentralizedPermissionService.canView({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
      targetId: id
    });
    if (!canView) {
      return next(AppError.forbidden("You do not have permission to view this page"));
    }

    const result = await workspacePageService.getAiContext(id, user.organizationId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/translate:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Translate page content
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/pages/:id/translate", requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const { id } = pageIdParamSchema.parse(req.params);
    const { targetLanguage } = translatePageSchema.parse(req.body);

    const canEdit = await CentralizedPermissionService.canEdit({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
      targetId: id
    });
    if (!canEdit) {
      return next(AppError.forbidden("You do not have permission to translate this page"));
    }

    const result = await workspacePageService.translatePage(id, user.organizationId, targetLanguage);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/pages/{id}/wiki:
 *   post:
 *     tags:
 *       - Workspace
 *     summary: Convert page to wiki
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/pages/:id/wiki", requireAuth, async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const { id } = pageIdParamSchema.parse(req.params);

    const canEdit = await CentralizedPermissionService.canEdit({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
      targetId: id
    });
    if (!canEdit) {
      return next(AppError.forbidden("You do not have permission to convert this page to a wiki"));
    }

    const result = await workspacePageService.turnIntoWiki(id, user.organizationId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.post("/databases/:databaseId/import/preview", async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const canImport = await CentralizedPermissionService.canImport({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
    });
    if (!canImport) {
      return next(AppError.forbidden("You do not have permission to import data"));
    }

    const { databaseId } = databaseIdParamSchema.parse(req.params);
    const database = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId: user.organizationId },
    });
    if (!database) {
      return next(AppError.notFound("Database not found or belongs to another organization"));
    }

    const { data } = importPreviewSchema.parse(req.body);

    const schema = await workspaceImportService.previewImport(data);
    res.status(200).json({ success: true, data: schema });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/databases/{databaseId}/import/commit:
 *   post:
 *     tags:
 *       - Workspace Databases
 *     summary: Commit an import to a database
 *     description: |
 *       Bulk creates database properties and rows based on the user-confirmed schema.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: databaseId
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
 *               - schema
 *               - rows
 *             properties:
 *               schema:
 *                 type: object
 *                 additionalProperties:
 *                   type: string
 *               rows:
 *                 type: array
 *                 items:
 *                   type: object
 *     responses:
 *       200:
 *         description: Import committed successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 */
workspaceRouter.post("/databases/:databaseId/import/commit", async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const canImport = await CentralizedPermissionService.canImport({
      userId: user.userId,
      role: user.role,
      organizationId: user.organizationId,
      tokenType: "access",
    });
    if (!canImport) {
      return next(AppError.forbidden("You do not have permission to import data"));
    }

    const { databaseId } = databaseIdParamSchema.parse(req.params);
    const database = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId: user.organizationId },
    });
    if (!database) {
      return next(AppError.notFound("Database not found or belongs to another organization"));
    }

    const { schema, rows } = importCommitSchema.parse(req.body);

    const result = await workspaceImportService.commitImport(
      databaseId,
      user.organizationId,
      schema,
      rows
    );

    // Audit log for sensitive import mutation
    await AuditEventService.record({
      organizationId: user.organizationId,
      userId: user.userId,
      action: "IMPORT_COMMITTED",
      entity: "Database",
      entityId: databaseId,
      details: {
        rowCount: rows.length,
        propertyCount: Object.keys(schema).length,
      },
    });

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Day 1 — Workspace Core (Phase 2)
// ---------------------------------------------------------------------------

workspaceRouter.patch("/pages/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const body = updatePageSchema.parse(req.body);
    const page = await workspacePageService.updatePage(
      id,
      body,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: page });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.post("/pages/:id/restore", requireAuth, async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const result = await workspacePageService.restorePage(
      id,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.delete("/pages/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const result = await workspacePageService.archivePage(
      id,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.delete("/pages/:id/permanent", requireAuth, async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const result = await workspacePageService.permanentDeletePage(
      id,
      req.user!.organizationId!
    );
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

workspaceRouter.post("/pages/:id/duplicate", requireAuth, async (req, res, next) => {
  try {
    const { id } = pageIdParamSchema.parse(req.params);
    const result = await workspacePageService.duplicatePage(
      id,
      req.user!.userId!,
      req.user!.organizationId!
    );
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/{id}/reassign:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Reassign an existing task preserving assignment history
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/tasks/:id/reassign", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const taskId = req.params.id;
    const body = reassignTaskSchema.parse(req.body);

    const result = await workspaceAssignmentService.reassignTask(
      {
        ...body,
        taskId,
      },
      req.user
    );

    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/bulk-assign:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Bulk assign tasks using unified assignment engine
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/tasks/bulk-assign", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const body = bulkAssignTasksSchema.parse(req.body);
    const result = await workspaceAssignmentService.bulkAssignTasks(body, req.user);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /workspace/tasks/import-csv:
 *   post:
 *     tags:
 *       - Workspace Tasks
 *     summary: Import CSV task rows through assignment service enforcing RBAC
 *     security:
 *       - bearerAuth: []
 */
workspaceRouter.post("/tasks/import-csv", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      throw AppError.unauthorized("Authentication and organization context required");
    }
    const body = importTasksFromCsvSchema.parse(req.body);
    const result = await workspaceAssignmentService.importTasksFromCsv(body, req.user);
    res.status(201).json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

// Day 5 — Global Search

/**
 * @openapi
 * /workspace/search:
 *   get:
 *     tags:
 *       - Workspace Search
 *     summary: Global workspace search
 *     description: |
 *       Performs a permission-filtered, case-insensitive search across
 *       Workspace Pages (by title), Blocks (by JSON content), and
 *       Databases (by name) within the authenticated user's organization.
 *
 *       Results are grouped by entity type and support cursor-free
 *       page/limit pagination.  The user will only see entities they
 *       have created or have an explicit `PagePermission` entry for.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         schema:
 *           type: string
 *           minLength: 1
 *           maxLength: 500
 *         description: The search term (case-insensitive partial match)
 *         example: "Sprint Planning"
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *           default: 1
 *         description: 1-based page number
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 50
 *           default: 20
 *         description: Maximum results per entity group
 *     responses:
 *       200:
 *         description: Search results grouped by entity type
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     query:
 *                       type: string
 *                       example: "Sprint Planning"
 *                     page:
 *                       type: integer
 *                       example: 1
 *                     limit:
 *                       type: integer
 *                       example: 20
 *                     results:
 *                       type: object
 *                       properties:
 *                         pages:
 *                           type: object
 *                           properties:
 *                             items:
 *                               type: array
 *                               items:
 *                                 $ref: '#/components/schemas/WorkspaceSearchResultItem'
 *                             total:
 *                               type: integer
 *                               example: 3
 *                         blocks:
 *                           type: object
 *                           properties:
 *                             items:
 *                               type: array
 *                               items:
 *                                 $ref: '#/components/schemas/WorkspaceSearchResultItem'
 *                             total:
 *                               type: integer
 *                               example: 12
 *                         databases:
 *                           type: object
 *                           properties:
 *                             items:
 *                               type: array
 *                               items:
 *                                 $ref: '#/components/schemas/WorkspaceSearchResultItem'
 *                             total:
 *                               type: integer
 *                               example: 1
 *                     totalResults:
 *                       type: integer
 *                       example: 16
 *       400:
 *         description: Validation error (missing or invalid query parameter)
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Unauthorized — missing or invalid Bearer token
 */
workspaceRouter.get("/search", async (req, res, next) => {
  try {
    const user = req.user;
    if (!user || !user.organizationId) {
      return next(
        AppError.unauthorized(
          "Authentication and organization context required",
        ),
      );
    }

    const { q, page, limit } = searchQuerySchema.parse(req.query);

    const results = await workspaceSearchService.searchWorkspace(
      { q, page, limit },
      user.organizationId,
      user.userId,
    );

    return res.status(200).json({ success: true, data: results });
  } catch (err) {
    return next(err);
  }
});

