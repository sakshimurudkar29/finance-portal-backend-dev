import { Router } from "express";
import { AppError } from "../shared/error";
import { canCreateActivity, canReadActivity } from "../services/permissionService";
import {
  createSequenceSchema,
  updateSequenceSchema,
  enrollTargetSchema,
  sequenceFilterSchema,
  enrollmentFilterSchema,
} from "../validators/salesSequence.validator";
import { SequenceEngineService } from "../services/sales/sequenceEngine.service";

export const salesSequenceRouter = Router();

/**
 * @openapi
 * /api/sales/sequences:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Create a sales cadence sequence
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, steps]
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               exitCriteria:
 *                 type: object
 *                 properties:
 *                   stopOnReply:
 *                     type: boolean
 *                   stopOnOptOut:
 *                     type: boolean
 *                   stopOnConversion:
 *                     type: boolean
 *               steps:
 *                 type: array
 *                 items:
 *                   type: object
 *                   required: [stepOrder, stepType]
 *                   properties:
 *                     stepOrder:
 *                       type: integer
 *                     stepType:
 *                       type: string
 *                       enum: [SEND_EMAIL, SEND_WHATSAPP, CALL_TASK, WAIT_DELAY, WAIT_CONDITION, BRANCH_CONDITION, CUSTOM_ACTION]
 *                     name:
 *                       type: string
 *                     config:
 *                       type: object
 *     responses:
 *       201:
 *         description: Sequence created successfully.
 */
salesSequenceRouter.post("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to create sequences."));
    }

    const organizationId = user.organizationId!;
    const body = createSequenceSchema.parse(req.body);
    const sequence = await SequenceEngineService.createSequence(organizationId, body);

    res.status(201).json({
      success: true,
      sequence,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences:
 *   get:
 *     tags: [Sales Sequences]
 *     summary: List sequences
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [DRAFT, ACTIVE, PAUSED, ARCHIVED]
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: List of sequences.
 */
salesSequenceRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view sequences."));
    }

    const organizationId = user.organizationId!;
    const filter = sequenceFilterSchema.parse(req.query);
    const result = await SequenceEngineService.listSequences(organizationId, filter);

    res.json({
      success: true,
      items: result.items,
      total: result.total,
      limit: filter.limit,
      offset: filter.offset,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/enrollments:
 *   get:
 *     tags: [Sales Sequences]
 *     summary: List sequence enrollments
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: sequenceId
 *         schema:
 *           type: string
 *       - in: query
 *         name: targetEntityType
 *         schema:
 *           type: string
 *       - in: query
 *         name: targetEntityId
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [ACTIVE, PAUSED, COMPLETED, TERMINATED_REPLY, TERMINATED_OPT_OUT, TERMINATED_CONVERTED, CANCELLED, FAILED]
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: List of enrollments.
 */
salesSequenceRouter.get("/enrollments", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const filter = enrollmentFilterSchema.parse(req.query);
    const result = await SequenceEngineService.listEnrollments(organizationId, filter);

    res.json({
      success: true,
      items: result.items,
      total: result.total,
      limit: filter.limit,
      offset: filter.offset,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/enrollments/{id}:
 *   get:
 *     tags: [Sales Sequences]
 *     summary: Get enrollment status and execution logs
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
 *         description: Enrollment details and logs.
 */
salesSequenceRouter.get("/enrollments/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const enrollment = await SequenceEngineService.getEnrollmentById(req.params.id, organizationId);
    res.json({ success: true, enrollment });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/enrollments/{id}/pause:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Pause an active enrollment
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
 *         description: Enrollment paused.
 */
salesSequenceRouter.post("/enrollments/:id/pause", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const enrollment = await SequenceEngineService.pauseEnrollment(req.params.id, organizationId, user.userId);
    res.json({ success: true, enrollment });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/enrollments/{id}/resume:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Resume a paused enrollment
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
 *         description: Enrollment resumed.
 */
salesSequenceRouter.post("/enrollments/:id/resume", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const enrollment = await SequenceEngineService.resumeEnrollment(req.params.id, organizationId, user.userId);
    res.json({ success: true, enrollment });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/enrollments/{id}/stop:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Stop/cancel an enrollment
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
 *         description: Enrollment stopped.
 */
salesSequenceRouter.post("/enrollments/:id/stop", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const reason = req.body?.reason;
    const enrollment = await SequenceEngineService.stopEnrollment(req.params.id, organizationId, user.userId, reason);
    res.json({ success: true, enrollment });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/tick:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Worker tick endpoint to process due sequence steps
 *     description: Claims and executes due steps idempotently across active enrollments.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Tick execution summary.
 */
salesSequenceRouter.post("/tick", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const batchSize = req.body?.batchSize || 25;
    const result = await SequenceEngineService.processSequenceTick(organizationId, batchSize);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}:
 *   get:
 *     tags: [Sales Sequences]
 *     summary: Get sequence detail with steps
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
 *         description: Sequence detail.
 *       404:
 *         description: Sequence not found.
 */
salesSequenceRouter.get("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const sequence = await SequenceEngineService.getSequenceById(req.params.id, organizationId);
    res.json({ success: true, sequence });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}:
 *   patch:
 *     tags: [Sales Sequences]
 *     summary: Update sequence definition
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
 *         description: Updated sequence.
 */
salesSequenceRouter.patch("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const body = updateSequenceSchema.parse(req.body);
    const sequence = await SequenceEngineService.updateSequence(req.params.id, organizationId, body);
    res.json({ success: true, sequence });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}/activate:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Activate a sequence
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
 *         description: Sequence activated.
 */
salesSequenceRouter.post("/:id/activate", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const sequence = await SequenceEngineService.setSequenceStatus(req.params.id, organizationId, "ACTIVE");
    res.json({ success: true, sequence });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}/pause:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Pause a sequence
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
 *         description: Sequence paused.
 */
salesSequenceRouter.post("/:id/pause", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const sequence = await SequenceEngineService.setSequenceStatus(req.params.id, organizationId, "PAUSED");
    res.json({ success: true, sequence });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}/deactivate:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Deactivate / pause a sequence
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
 *         description: Sequence deactivated.
 */
salesSequenceRouter.post("/:id/deactivate", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const sequence = await SequenceEngineService.setSequenceStatus(req.params.id, organizationId, "PAUSED");
    res.json({ success: true, sequence });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}/archive:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Archive a sequence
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
 *         description: Sequence archived.
 */
salesSequenceRouter.post("/:id/archive", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const sequence = await SequenceEngineService.setSequenceStatus(req.params.id, organizationId, "ARCHIVED");
    res.json({ success: true, sequence });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}/enroll:
 *   post:
 *     tags: [Sales Sequences]
 *     summary: Enroll a target entity into a sequence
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
 *             required: [targetEntityType, targetEntityId]
 *             properties:
 *               targetEntityType:
 *                 type: string
 *                 enum: [CUSTOMER, CONTACT, LEAD]
 *               targetEntityId:
 *                 type: string
 *               metadata:
 *                 type: object
 *     responses:
 *       201:
 *         description: Target enrolled successfully.
 *       400:
 *         description: Target ineligible, opted out, or already enrolled.
 */
salesSequenceRouter.post("/:id/enroll", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to enroll targets."));
    }

    const organizationId = user.organizationId!;
    const body = enrollTargetSchema.parse(req.body);
    const enrollment = await SequenceEngineService.enrollTarget(
      organizationId,
      {
        sequenceId: req.params.id,
        targetEntityType: body.targetEntityType,
        targetEntityId: body.targetEntityId,
        metadata: body.metadata,
      },
      user.userId
    );

    res.status(201).json({
      success: true,
      enrollment,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/sequences/{id}/executions:
 *   get:
 *     tags: [Sales Sequences]
 *     summary: Inspect sequence execution logs
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, EXECUTING, COMPLETED, FAILED, SKIPPED]
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 50
 *       - in: query
 *         name: offset
 *         schema:
 *           type: integer
 *           default: 0
 *     responses:
 *       200:
 *         description: Execution logs for the sequence.
 */
salesSequenceRouter.get("/:id/executions", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view sequences."));
    }

    const organizationId = user.organizationId!;
    const status = req.query.status as any;
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const offset = req.query.offset ? Number(req.query.offset) : 0;

    const result = await SequenceEngineService.listSequenceExecutions(req.params.id, organizationId, {
      status,
      limit,
      offset,
    });

    res.json({
      success: true,
      items: result.items,
      total: result.total,
      limit,
      offset,
    });
  } catch (err) {
    next(err);
  }
});
