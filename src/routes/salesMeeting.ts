import { Router } from "express";
import { AppError } from "../shared/error";
import { canCreateActivity, canReadActivity } from "../services/permissionService";
import {
  meetingPrepRequestSchema,
  transcriptProcessRequestSchema,
} from "../validators/meetingIntelligence.validator";
import { meetingPreparationService } from "../services/sales/meetingPreparation.service";
import { meetingTranscriptService } from "../services/sales/meetingTranscript.service";

export const salesMeetingRouter = Router();

/**
 * @openapi
 * /api/sales/meetings/prep:
 *   post:
 *     tags: [Meeting Intelligence]
 *     summary: Generate grounded meeting preparation context
 *     description: Aggregates verified CRM facts across accounts, contacts, active deals, risks, recent activities, and commitments without fabricating data.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               meetingId:
 *                 type: string
 *               dealId:
 *                 type: string
 *               customerId:
 *                 type: string
 *               contactId:
 *                 type: string
 *               meetingTitle:
 *                 type: string
 *               scheduledStartTime:
 *                 type: string
 *                 format: date-time
 *               attendeeEmails:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Grounded meeting preparation brief.
 *       400:
 *         description: Validation error.
 */
salesMeetingRouter.post("/prep", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to access meeting intelligence."));
    }

    const organizationId = user.organizationId!;
    const body = meetingPrepRequestSchema.parse(req.body);

    const result = await meetingPreparationService.prepareMeeting({
      organizationId,
      ...body,
    });

    return res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/meetings/{id}/prep:
 *   get:
 *     tags: [Meeting Intelligence]
 *     summary: Generate grounded meeting preparation context by meeting ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Meeting ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Grounded meeting preparation brief.
 *       404:
 *         description: Not found.
 */
salesMeetingRouter.get("/:id/prep", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to access meeting intelligence."));
    }

    const organizationId = user.organizationId!;
    const result = await meetingPreparationService.prepareMeeting({
      organizationId,
      meetingId: req.params.id,
    });

    return res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/meetings/transcript:
 *   post:
 *     tags: [Meeting Intelligence]
 *     summary: Ingest and process meeting transcript through AI intelligence pipeline
 *     description: Accepts a meeting transcript and extracts structured summary, action items, commitments, objections, and requirements with explicit lifecycle states.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [transcript]
 *             properties:
 *               transcript:
 *                 type: string
 *               meetingId:
 *                 type: string
 *               activityId:
 *                 type: string
 *               dealId:
 *                 type: string
 *               customerId:
 *                 type: string
 *               contactId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Transcript processing completed or state updated.
 *       400:
 *         description: Validation error.
 */
salesMeetingRouter.post("/transcript", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to process meeting transcripts."));
    }

    const organizationId = user.organizationId!;
    const body = transcriptProcessRequestSchema.parse(req.body);

    const result = await meetingTranscriptService.processTranscript({
      organizationId,
      ...body,
    });

    return res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/sales/meetings/{id}/intelligence:
 *   get:
 *     tags: [Meeting Intelligence]
 *     summary: Retrieve structured meeting intelligence
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Meeting Intelligence ID or Meeting ID
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Structured meeting intelligence record.
 *       404:
 *         description: Not found.
 */
salesMeetingRouter.get(["/:id/intelligence", "/intelligence/:id"], async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view meeting intelligence."));
    }

    const organizationId = user.organizationId!;
    const result = await meetingTranscriptService.getIntelligenceById(organizationId, req.params.id);

    return res.json({
      success: true,
      data: result,
    });
  } catch (err) {
    return next(err);
  }
});
