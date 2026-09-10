import { Router } from "express";
import { z } from "zod";
import { workspacePageService } from "../services/workspace/WorkspacePageService";
import { AppError } from "../shared/error";
import { TaskService } from "../services/task.service";
import { bulkUpdateTasksSchema } from "../validators/task.validator";
import { workspaceBlockService } from "../services/workspace/WorkspaceBlockService";
import { WorkspaceBlockType } from "@prisma/client";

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
workspaceRouter.post("/pages", async (req, res, next) => {
  try {
    const body = createPageSchema.parse(req.body);
    const page = await workspacePageService.createPage(
      body,
      req.user!.organizationId!,
      req.user!.userId,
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
      input.workspaceId || workspaceHeader
    );

    return res.status(200).json(result);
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


