import { Router } from "express";
import { AppError } from "../shared/error";
import { canCreateActivity, canReadActivity } from "../services/permissionService";
import {
  activityIngestionRequestSchema,
  activityQuerySchema,
  manualReviewDismissSchema,
  manualReviewResolveSchema,
} from "../validators/capturedActivity.validator";
import { activityCaptureService } from "../services/activityCapture/activityCapture.service";
import { activityManualReviewService } from "../services/activityCapture/activityManualReview.service";
import { ActivityChannel, ACTIVITY_CHANNELS } from "../contracts/capturedActivity.contract";

export const salesActivityRouter = Router();

/**
 * @openapi
 * /api/sales/activities:
 *   post:
 *     tags: [Sales Activities]
 *     summary: Ingest sales activity from any supported channel
 *     description: Ingests an activity event from Email, Calendar, Calls, Meetings, or WhatsApp. Enforces normalization, deduplication, deterministic-first identity resolution, and manual review routing.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [payload]
 *             properties:
 *               channel:
 *                 type: string
 *                 enum: [EMAIL, CALENDAR, CALLS, MEETINGS, WHATSAPP]
 *               source:
 *                 type: string
 *               externalId:
 *                 type: string
 *               payload:
 *                 type: object
 *               customerId:
 *                 type: string
 *               dealId:
 *                 type: string
 *               contactId:
 *                 type: string
 *               leadId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Activity captured or duplicate detected.
 *       201:
 *         description: New activity captured successfully.
 *       400:
 *         description: Validation error.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Forbidden.
 */
salesActivityRouter.post(["/", "/capture"], async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to create activities."));
    }

    const organizationId = user.organizationId!;
    const body = activityIngestionRequestSchema.parse(req.body);

    const result = await activityCaptureService.captureActivity({
      organizationId,
      createdById: user.userId,
      channel: body.channel,
      source: body.source,
      externalId: body.externalId,
      payload: body.payload,
      occurredAt: body.occurredAt,
      customerId: body.customerId,
      dealId: body.dealId,
      contactId: body.contactId,
      companyId: body.companyId,
      leadId: body.leadId,
    });

    const statusCode = result.isDuplicate ? 200 : 201;
    return res.status(statusCode).json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities/{channel}:
 *   post:
 *     tags: [Sales Activities]
 *     summary: Ingest activity via channel-specific endpoint
 *     description: Ingests an activity for a specific channel (EMAIL, CALENDAR, CALLS, MEETINGS, WHATSAPP).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: channel
 *         required: true
 *         schema:
 *           type: string
 *           enum: [email, calendar, calls, meetings, whatsapp]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Activity processed.
 *       201:
 *         description: Activity created.
 */
salesActivityRouter.post(["/:channel(email|calendar|calls|meetings|whatsapp|EMAIL|CALENDAR|CALLS|MEETINGS|WHATSAPP)", "/capture/:channel"], async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to create activities."));
    }

    const rawChannel = req.params.channel.toUpperCase();
    if (!ACTIVITY_CHANNELS.includes(rawChannel as ActivityChannel)) {
      return next(
        AppError.badRequest(
          `Invalid channel "${req.params.channel}". Supported channels: ${ACTIVITY_CHANNELS.join(", ")}`
        )
      );
    }

    const organizationId = user.organizationId!;
    const channel = rawChannel as ActivityChannel;

    // Body may be the payload directly or wrapped in { payload: ... }
    const payload = req.body.payload !== undefined ? req.body.payload : req.body;

    const result = await activityCaptureService.captureActivity({
      organizationId,
      createdById: user.userId,
      channel,
      source: req.body.source || channel,
      externalId: req.body.externalId,
      payload,
      occurredAt: req.body.occurredAt,
      customerId: req.body.customerId,
      dealId: req.body.dealId,
      contactId: req.body.contactId,
      companyId: req.body.companyId,
      leadId: req.body.leadId,
    });

    const statusCode = result.isDuplicate ? 200 : 201;
    return res.status(statusCode).json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities:
 *   get:
 *     tags: [Sales Activities]
 *     summary: Retrieve captured activities with filtering and pagination
 *     description: Returns captured sales activities scoped to the caller's organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: channel
 *         schema:
 *           type: string
 *       - in: query
 *         name: customerId
 *         schema:
 *           type: string
 *       - in: query
 *         name: dealId
 *         schema:
 *           type: string
 *       - in: query
 *         name: contactId
 *         schema:
 *           type: string
 *       - in: query
 *         name: identityStatus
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
 *         description: List of captured activities.
 */
salesActivityRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view activities."));
    }

    const organizationId = user.organizationId!;
    const query = activityQuerySchema.parse(req.query);

    const result = await activityCaptureService.listActivities(organizationId, query);
    return res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities/reviews:
 *   get:
 *     tags: [Sales Activities]
 *     summary: List manual review records for ambiguous activities
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, RESOLVED, DISMISSED]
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
 *         description: List of manual review records.
 */
salesActivityRouter.get("/reviews", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view activity reviews."));
    }

    const organizationId = user.organizationId!;
    const status = req.query.status as string | undefined;
    const page = req.query.page ? parseInt(String(req.query.page), 10) : 1;
    const limit = req.query.limit ? parseInt(String(req.query.limit), 10) : 20;

    const result = await activityManualReviewService.listReviews({
      organizationId,
      status,
      page,
      limit,
    });

    return res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities/reviews/{id}:
 *   get:
 *     tags: [Sales Activities]
 *     summary: Get single manual review record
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
 *         description: Manual review record details.
 */
salesActivityRouter.get("/reviews/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view activity reviews."));
    }

    const organizationId = user.organizationId!;
    const review = await activityManualReviewService.getReviewById(organizationId, req.params.id);

    return res.json({
      success: true,
      data: review,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities/reviews/{id}/resolve:
 *   post:
 *     tags: [Sales Activities]
 *     summary: Resolve manual review by linking chosen customer or deal
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               customerId:
 *                 type: string
 *               dealId:
 *                 type: string
 *               decision:
 *                 type: string
 *                 default: LINKED_EXISTING
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Manual review resolved.
 */
salesActivityRouter.post("/reviews/:id/resolve", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to modify activity reviews."));
    }

    const organizationId = user.organizationId!;
    const body = manualReviewResolveSchema.parse(req.body);

    const updated = await activityManualReviewService.resolveReview({
      organizationId,
      reviewId: req.params.id,
      reviewerId: user.userId,
      customerId: body.customerId,
      dealId: body.dealId,
      decision: body.decision,
      notes: body.notes,
    });

    return res.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities/reviews/{id}/dismiss:
 *   post:
 *     tags: [Sales Activities]
 *     summary: Dismiss manual review without linking customer
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Manual review dismissed.
 */
salesActivityRouter.post("/reviews/:id/dismiss", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to modify activity reviews."));
    }

    const organizationId = user.organizationId!;
    const body = manualReviewDismissSchema.parse(req.body);

    const updated = await activityManualReviewService.dismissReview({
      organizationId,
      reviewId: req.params.id,
      reviewerId: user.userId,
      notes: body.notes,
    });

    return res.json({
      success: true,
      data: updated,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/activities/{id}:
 *   get:
 *     tags: [Sales Activities]
 *     summary: Get captured activity by ID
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
 *         description: Captured activity details.
 *       404:
 *         description: Activity not found.
 */
salesActivityRouter.get("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view activities."));
    }

    const organizationId = user.organizationId!;
    const activity = await activityCaptureService.getActivityById(organizationId, req.params.id);

    return res.json({
      success: true,
      data: activity,
    });
  } catch (err) {
    return next(err);
  }
});
