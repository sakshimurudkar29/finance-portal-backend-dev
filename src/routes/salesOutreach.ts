import { Router } from "express";
import { AppError } from "../shared/error";
import { canCreateActivity, canReadActivity } from "../services/permissionService";
import {
  generateOutreachSchema,
  updateDraftStatusSchema,
  outreachDraftFilterSchema,
} from "../validators/salesOutreach.validator";
import { GroundedOutreachService } from "../services/sales/groundedOutreach.service";

export const salesOutreachRouter = Router();

/**
 * @openapi
 * /api/sales/outreach/generate:
 *   post:
 *     tags: [Sales Grounded Outreach]
 *     summary: Generate grounded personalized outreach draft
 *     description: Generates an outreach draft strictly grounded in CRM records, recent activities, meeting briefs, and approved knowledge. Returns verifiable citations. Never sends autonomously.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [targetEntityType, targetEntityId, channel]
 *             properties:
 *               targetEntityType:
 *                 type: string
 *                 enum: [CUSTOMER, DEAL, CONTACT, LEAD]
 *               targetEntityId:
 *                 type: string
 *               channel:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, CALL_SCRIPT, LINKEDIN]
 *               tone:
 *                 type: string
 *                 enum: [PROFESSIONAL, CASUAL, PERSUASIVE, URGENT]
 *               objective:
 *                 type: string
 *               templateId:
 *                 type: string
 *               customPromptInstructions:
 *                 type: string
 *     responses:
 *       201:
 *         description: Grounded outreach draft created in DRAFT status.
 *       400:
 *         description: Validation error.
 */
salesOutreachRouter.post("/generate", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canCreateActivity(user)) {
      return next(AppError.forbidden("You do not have permission to generate outreach."));
    }

    const organizationId = user.organizationId!;
    const body = generateOutreachSchema.parse(req.body);
    const draft = await GroundedOutreachService.generateOutreach(organizationId, body, user.userId);

    res.status(201).json({
      success: true,
      draft,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/outreach/drafts:
 *   get:
 *     tags: [Sales Grounded Outreach]
 *     summary: List generated outreach drafts
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: targetEntityType
 *         schema:
 *           type: string
 *       - in: query
 *         name: targetEntityId
 *         schema:
 *           type: string
 *       - in: query
 *         name: channel
 *         schema:
 *           type: string
 *           enum: [EMAIL, WHATSAPP, CALL_SCRIPT, LINKEDIN]
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [DRAFT, APPROVED, SENT, DISCARDED]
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
 *         description: Paginated outreach drafts.
 */
salesOutreachRouter.get("/drafts", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view outreach drafts."));
    }

    const organizationId = user.organizationId!;
    const filter = outreachDraftFilterSchema.parse(req.query);
    const result = await GroundedOutreachService.listDrafts(organizationId, filter);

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
 * /api/sales/outreach/drafts/{id}:
 *   get:
 *     tags: [Sales Grounded Outreach]
 *     summary: Get outreach draft details and grounding citations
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
 *         description: Outreach draft details.
 *       404:
 *         description: Draft not found.
 */
salesOutreachRouter.get("/drafts/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const draft = await GroundedOutreachService.getDraftById(req.params.id, organizationId);
    res.json({ success: true, draft });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /api/sales/outreach/drafts/{id}/status:
 *   patch:
 *     tags: [Sales Grounded Outreach]
 *     summary: Update draft status (APPROVED, DISCARDED, SENT)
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
 *             required: [status]
 *             properties:
 *               status:
 *                 type: string
 *                 enum: [APPROVED, DISCARDED, SENT]
 *     responses:
 *       200:
 *         description: Draft status updated.
 */
salesOutreachRouter.patch("/drafts/:id/status", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const body = updateDraftStatusSchema.parse(req.body);
    const draft = await GroundedOutreachService.updateDraftStatus(
      req.params.id,
      organizationId,
      body.status,
      { id: user.userId }
    );
    res.json({ success: true, draft });
  } catch (err) {
    next(err);
  }
});
