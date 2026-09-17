import { Router, Request, Response, NextFunction } from "express";
import { AppError } from "../shared/error";
import { CentralizedPermissionService } from "../services/permission/centralizedPermission.service";
import { PipelineService } from "../services/pipeline/pipeline.service";
import { PipelineStageService } from "../services/pipeline/pipelineStage.service";
import {
  createPipelineSchema,
  createStageInputSchema,
  queryPipelineSchema,
  reorderStagesSchema,
  updatePipelineSchema,
  updateStageInputSchema,
} from "../validators/pipeline.validator";

export const pipelineRouter = Router();

/**
 * Middleware: Verify user has administrative/managerial permission to modify pipeline configuration
 */
function requirePipelineAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user || !CentralizedPermissionService.canManagePipeline(req.user)) {
    return next(AppError.forbidden("You do not have permission to manage pipeline configuration"));
  }
  return next();
}

// ============================================================================
// PIPELINE CRUD ENDPOINTS
// ============================================================================

/**
 * @openapi
 * /pipelines:
 *   post:
 *     tags: [Pipelines]
 *     summary: Create a new sales pipeline with optional stages
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 example: Enterprise Software Pipeline
 *               description:
 *                 type: string
 *                 example: Standard sales motion for ACV > $50k
 *               product:
 *                 type: string
 *                 example: Cloud ERP
 *               region:
 *                 type: string
 *                 example: North America
 *               businessUnit:
 *                 type: string
 *                 example: Enterprise
 *               salesMotion:
 *                 type: string
 *                 example: OUTBOUND
 *               isActive:
 *                 type: boolean
 *                 default: true
 *               stages:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [name]
 *                   properties:
 *                     name:
 *                       type: string
 *                     order:
 *                       type: integer
 *                     requiredFields:
 *                       type: array
 *                       items:
 *                         type: string
 *     responses:
 *       201:
 *         description: Pipeline created successfully
 *       400:
 *         description: Invalid input or validation error
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 */
pipelineRouter.post("/", requirePipelineAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const input = createPipelineSchema.parse(req.body);
    const pipeline = await PipelineService.createPipeline(organizationId, input, req.user!.userId);
    return res.status(201).json(pipeline);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /pipelines:
 *   get:
 *     tags: [Pipelines]
 *     summary: List all pipelines for the organization with stage metadata
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: product
 *         schema:
 *           type: string
 *       - in: query
 *         name: region
 *         schema:
 *           type: string
 *       - in: query
 *         name: businessUnit
 *         schema:
 *           type: string
 *       - in: query
 *         name: salesMotion
 *         schema:
 *           type: string
 *       - in: query
 *         name: isActive
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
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
 *         description: List of pipelines with ordered stages
 *       401:
 *         description: Unauthorized
 */
pipelineRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const query = queryPipelineSchema.parse(req.query);
    const result = await PipelineService.listPipelines(organizationId, query);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /pipelines/{id}:
 *   get:
 *     tags: [Pipelines]
 *     summary: Get pipeline details with ordered stages and validation rules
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
 *         description: Pipeline details
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Pipeline not found
 */
pipelineRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const pipeline = await PipelineService.getPipelineById(organizationId, req.params.id);
    return res.status(200).json(pipeline);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /pipelines/{id}:
 *   patch:
 *     tags: [Pipelines]
 *     summary: Update pipeline configuration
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
 *               product:
 *                 type: string
 *               region:
 *                 type: string
 *               businessUnit:
 *                 type: string
 *               salesMotion:
 *                 type: string
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Pipeline updated successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 *       404:
 *         description: Pipeline not found
 */
pipelineRouter.patch("/:id", requirePipelineAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const input = updatePipelineSchema.parse(req.body);
    const updated = await PipelineService.updatePipeline(organizationId, req.params.id, input);
    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /pipelines/{id}:
 *   delete:
 *     tags: [Pipelines]
 *     summary: Delete or deactivate pipeline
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
 *         description: Pipeline deleted or deactivated
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 *       404:
 *         description: Pipeline not found
 */
pipelineRouter.delete("/:id", requirePipelineAdmin, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const result = await PipelineService.deletePipeline(organizationId, req.params.id);
    return res.status(200).json(result);
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// PIPELINE STAGE ENDPOINTS
// ============================================================================

/**
 * @openapi
 * /pipelines/{pipelineId}/stages/reorder:
 *   patch:
 *     tags: [Pipelines]
 *     summary: Reorder pipeline stages and persist positions
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pipelineId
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
 *               stageOrders:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [stageId, order]
 *                   properties:
 *                     stageId:
 *                       type: string
 *                     order:
 *                       type: integer
 *               stageIds:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Stages reordered successfully
 *       400:
 *         description: Invalid order payload or stage mismatch
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 *       404:
 *         description: Pipeline not found
 */
pipelineRouter.patch(
  "/:pipelineId/stages/reorder",
  requirePipelineAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const input = reorderStagesSchema.parse(req.body);
      const stages = await PipelineStageService.reorderStages(organizationId, req.params.pipelineId, input);
      return res.status(200).json(stages);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /pipelines/{pipelineId}/stages:
 *   post:
 *     tags: [Pipelines]
 *     summary: Create a stage in a pipeline with criteria and validation rules
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pipelineId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name]
 *             properties:
 *               name:
 *                 type: string
 *                 example: Proposal Review
 *               description:
 *                 type: string
 *               order:
 *                 type: integer
 *               requiredFields:
 *                 type: array
 *                 items:
 *                   type: string
 *                 example: ["amount", "contactId", "closeDate"]
 *               entryCriteria:
 *                 type: array
 *                 items:
 *                   type: object
 *               exitCriteria:
 *                 type: array
 *                 items:
 *                   type: object
 *               validationRules:
 *                 type: array
 *                 items:
 *                   type: object
 *               isActive:
 *                 type: boolean
 *     responses:
 *       201:
 *         description: Stage created successfully
 *       400:
 *         description: Invalid stage input
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 *       404:
 *         description: Pipeline not found
 */
pipelineRouter.post(
  "/:pipelineId/stages",
  requirePipelineAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const input = createStageInputSchema.parse(req.body);
      const stage = await PipelineStageService.createStage(organizationId, req.params.pipelineId, input);
      return res.status(201).json(stage);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /pipelines/{pipelineId}/stages:
 *   get:
 *     tags: [Pipelines]
 *     summary: List all stages for a pipeline in persistent order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pipelineId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: List of stages in persistent order
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Pipeline not found
 */
pipelineRouter.get("/:pipelineId/stages", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const stages = await PipelineStageService.listStages(organizationId, req.params.pipelineId);
    return res.status(200).json(stages);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /pipelines/{pipelineId}/stages/{stageId}:
 *   get:
 *     tags: [Pipelines]
 *     summary: Get stage details with required fields, criteria, and validation rules
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pipelineId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: stageId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Stage details
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Stage or pipeline not found
 */
pipelineRouter.get("/:pipelineId/stages/:stageId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user!.organizationId!;
    const stage = await PipelineStageService.getStageById(organizationId, req.params.pipelineId, req.params.stageId);
    return res.status(200).json(stage);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /pipelines/{pipelineId}/stages/{stageId}:
 *   patch:
 *     tags: [Pipelines]
 *     summary: Update stage configuration, criteria, or validation rules
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pipelineId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: stageId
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
 *               order:
 *                 type: integer
 *               requiredFields:
 *                 type: array
 *                 items:
 *                   type: string
 *               entryCriteria:
 *                 type: array
 *                 items:
 *                   type: object
 *               exitCriteria:
 *                 type: array
 *                 items:
 *                   type: object
 *               validationRules:
 *                 type: array
 *                 items:
 *                   type: object
 *               isActive:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Stage updated successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 *       404:
 *         description: Stage not found
 */
pipelineRouter.patch(
  "/:pipelineId/stages/:stageId",
  requirePipelineAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const input = updateStageInputSchema.parse(req.body);
      const updated = await PipelineStageService.updateStage(
        organizationId,
        req.params.pipelineId,
        req.params.stageId,
        input
      );
      return res.status(200).json(updated);
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /pipelines/{pipelineId}/stages/{stageId}:
 *   delete:
 *     tags: [Pipelines]
 *     summary: Delete stage and re-index remaining stages
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: pipelineId
 *         required: true
 *         schema:
 *           type: string
 *       - in: path
 *         name: stageId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Stage deleted successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Admin permission required
 *       404:
 *         description: Stage not found
 */
pipelineRouter.delete(
  "/:pipelineId/stages/:stageId",
  requirePipelineAdmin,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user!.organizationId!;
      const result = await PipelineStageService.deleteStage(
        organizationId,
        req.params.pipelineId,
        req.params.stageId
      );
      return res.status(200).json(result);
    } catch (err) {
      return next(err);
    }
  }
);

