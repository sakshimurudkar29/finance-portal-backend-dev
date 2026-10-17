import express from "express";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { canCreateActivity } from "../services/permissionService";
import { createActivitySchema } from "../validators/activity.validator";
import { activityTimelineSchema } from "../validators/activity.validator";
import { getActivityTimeline } from "../services/activityTimeline.service";

import { sanitizeActivityMessage } from "../services/timeline.mapper";

const router = express.Router();

/**
 * @swagger
 * /activities/get-activities:
 *   get:
 *     summary: Get Activities
 *     tags: [Activities]
 *     parameters:
 *       - in: query
 *         name: entityType
 *         schema:
 *           type: string
 *       - in: query
 *         name: entityId
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Activities fetched
 */
const getActivitiesHandler = async (req: any, res: any, next: any) => {
  try {
    const { entityType, entityId } = req.query;
    const orgId = req.user.organizationId;

    const activities = await prisma.activity.findMany({
      where: {
        organizationId: orgId,
        ...(entityType && entityId
          ? { entityType: entityType as any, entityId: String(entityId) }
          : {}),
      },
      include: {
        createdBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
      take: 20,
    });

const sanitized = activities.map((a) => ({
      ...a,
      message: sanitizeActivityMessage(a.message),
    }));

    return res.json(sanitized);
  } catch (error) {
    return next(error);
  }
};

router.get("/", getActivitiesHandler);
router.get("/get-activities", getActivitiesHandler);

/**
 * @swagger
 * /activities/create-activity:
 *   post:
 *     tags:
 *       - Activities
 *     summary: Create a new activity
 *     description: Creates a new activity for a Lead, Deal, Contact, or Company within the authenticated user's organization.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - entityType
 *               - entityId
 *               - type
 *               - message
 *             properties:
 *               entityType:
 *                 type: string
 *                 enum:
 *                   - LEAD
 *                   - DEAL
 *                   - CONTACT
 *                   - COMPANY
 *                 example: LEAD
 *               entityId:
 *                 type: string
 *                 example: cmxxxxxxxxxxxxxxxx
 *               type:
 *                 type: string
 *                 example: NOTE
 *               message:
 *                 type: string
 *                 example: Customer contacted successfully.
 *               metadata:
 *                 type: object
 *                 additionalProperties: true
 *                 example:
 *                   source: Swagger
 *                   priority: High
 *     responses:
 *       201:
 *         description: Activity created successfully.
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
 *                     id:
 *                       type: string
 *                       example: cmxxxxxxxxxxxxxxxx
 *                     organizationId:
 *                       type: string
 *                       example: ORG-94478
 *                     entityType:
 *                       type: string
 *                       example: LEAD
 *                     entityId:
 *                       type: string
 *                       example: cmxxxxxxxxxxxxxxxx
 *                     type:
 *                       type: string
 *                       example: NOTE
 *                     message:
 *                       type: string
 *                       example: Customer contacted successfully.
 *                     metadata:
 *                       type: object
 *                     createdById:
 *                       type: string
 *                       example: cmxxxxxxxxxxxxxxxx
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *                     createdBy:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                           example: cmxxxxxxxxxxxxxxxx
 *                         name:
 *                           type: string
 *                           example: John Doe
 *       400:
 *         description: Validation error.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: You do not have permission to create activities.
 *       500:
 *         description: Internal server error.
 */
const createActivityHandler = async (req: any, res: any, next: any) => {
  try {
    const user = req.user;

    if (!canCreateActivity(user)) {
      return next(
        AppError.forbidden(
          "You do not have permission to create activities."
        )
      );
    }

    const input = createActivitySchema.parse(req.body);

    // Validate foreign-key reference integrity for the target entity
    if (input.entityType === "LEAD") {
      const lead = await prisma.lead.findFirst({
        where: { id: input.entityId, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!lead) {
        return next(AppError.notFound("Referenced Lead not found in organization."));
      }
    } else if (input.entityType === "DEAL") {
      const deal = await prisma.deal.findFirst({
        where: { id: input.entityId, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!deal) {
        return next(AppError.notFound("Referenced Deal not found in organization."));
      }
    } else if (input.entityType === "CONTACT") {
      const contact = await prisma.contact.findFirst({
        where: { id: input.entityId, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!contact) {
        return next(AppError.notFound("Referenced Contact not found in organization."));
      }
    } else if (input.entityType === "COMPANY") {
      const company = await prisma.company.findFirst({
        where: { id: input.entityId, organizationId: user.organizationId },
        select: { id: true },
      });
      if (!company) {
        return next(AppError.notFound("Referenced Company not found in organization."));
      }
    }

    const activity = await prisma.activity.create({
      data: {
        organizationId: user.organizationId,
        entityType: input.entityType,
        entityId: input.entityId,
        type: input.type,
        message: input.message,
        metadata: input.metadata,
        createdById: user.userId,
      },
      include: {
        createdBy: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    return res.status(201).json({
      success: true,
      data: {
        ...activity,
        message: sanitizeActivityMessage(activity.message),
      },
    });
  } catch (error) {
    return next(error);
  }
};

router.post("/", createActivityHandler);
router.post("/create-activity", createActivityHandler);

/**
 * @swagger
 * /activities/timeline:
 *   get:
 *     summary: Get unified activity timeline
 *     tags: [Activities]
 *     description: |
 *       Returns a unified timeline for the specified entity by combining:
 *
 *       - Activities
 *       - Emails
 *       - Calls
 *       - Meetings
 *       - WhatsApp Messages
 *       - Lead Notes
 *
 *       Results are sorted by latest timestamp and support cursor-based pagination.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: entityType
 *         required: true
 *         description: CRM entity type.
 *         schema:
 *           type: string
 *           enum:
 *             - LEAD
 *             - DEAL
 *             - CONTACT
 *             - COMPANY
 *           example: LEAD
 *
 *       - in: query
 *         name: entityId
 *         required: true
 *         description: Entity ID.
 *         schema:
 *           type: string
 *           example: cmr7n9516001p96pw3a4p4rki
 *
 *       - in: query
 *         name: cursor
 *         required: false
 *         description: Cursor returned from previous response.
 *         schema:
 *           type: string
 *
 *       - in: query
 *         name: limit
 *         required: false
 *         description: Number of timeline items to return.
 *         schema:
 *           type: integer
 *           default: 20
 *           minimum: 1
 *           maximum: 100
 *           example: 20
 *
 *       - in: query
 *         name: types
 *         required: false
 *         description: |
 *           Comma-separated timeline sources.
 *
 *           Supported values:
 *           - ACTIVITY
 *           - EMAIL
 *           - CALL
 *           - MEETING
 *           - WHATSAPP
 *           - NOTE
 *         schema:
 *           type: string
 *           default: EMAIL,CALL,MEETING
 *           example: ACTIVITY,EMAIL,CALL,MEETING,WHATSAPP,NOTE
 *
 *     responses:
 *       200:
 *         description: Timeline fetched successfully.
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
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                         example: cmxxxxxxxxxxxxxxxx
 *                       source:
 *                         type: string
 *                         example: EMAIL
 *                       type:
 *                         type: string
 *                         example: EMAIL
 *                       title:
 *                         type: string
 *                         example: Follow-up Email
 *                       description:
 *                         type: string
 *                         example: Customer replied with requested documents.
 *                       actor:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                             example: cmxxxxxxxxxxxxxxxx
 *                           name:
 *                             type: string
 *                             example: Waquar Ali
 *                       timestamp:
 *                         type: string
 *                         format: date-time
 *                       metadata:
 *                         type: object
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     limit:
 *                       type: integer
 *                       example: 20
 *                     nextCursor:
 *                       type: string
 *                       nullable: true
 *                       example: cmxxxxxxxxxxxxxxxx
 *                     hasNext:
 *                       type: boolean
 *                       example: true
 *       400:
 *         description: Validation error.
 *       401:
 *         description: Unauthorized.
 *       500:
 *         description: Internal server error.
 */
router.get(
  "/timeline",
  async (req: any, res, next) => {
    try {
      const user = req.user;

      const input =
        activityTimelineSchema.parse(
          req.query
        );

      const timeline =
        await getActivityTimeline(
          user.organizationId,
          input
        );

      return res.status(200).json({
        success: true,
        ...timeline,
      });
    } catch (error) {
      return next(error);
    }
  }
);

export default router;