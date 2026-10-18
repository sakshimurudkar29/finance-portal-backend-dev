import express from "express";
import { ActivityEntityType, Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { canCreateActivity, canReadActivity } from "../services/permissionService";
import { createActivitySchema } from "../validators/activity.validator";
import { activityTimelineSchema } from "../validators/activity.validator";
import { getActivityTimeline } from "../services/activityTimeline.service";

import { sanitizeActivityMessage } from "../services/timeline.mapper";

const router = express.Router();

/**
 * Validates existence of the referenced target entity in the tenant organization.
 */
async function checkEntityExists(
  entityType: ActivityEntityType,
  entityId: string,
  organizationId: string
): Promise<boolean> {
  try {
    switch (entityType) {
      case ActivityEntityType.LEAD: {
        const lead = await prisma.lead.findFirst({
          where: { id: entityId, organizationId },
          select: { id: true },
        });
        return Boolean(lead);
      }
      case ActivityEntityType.DEAL: {
        const deal = await prisma.deal.findFirst({
          where: { id: entityId, organizationId },
          select: { id: true },
        });
        return Boolean(deal);
      }
      case ActivityEntityType.CONTACT: {
        const contact = await prisma.contact.findFirst({
          where: { id: entityId, organizationId },
          select: { id: true },
        });
        return Boolean(contact);
      }
      case ActivityEntityType.COMPANY: {
        const company = await prisma.company.findFirst({
          where: { id: entityId, organizationId },
          select: { id: true },
        });
        return Boolean(company);
      }
      default:
        return false;
    }
  } catch {
    return false;
  }
}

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
    const user = req.user;
    const orgId = user?.organizationId;

    if (!orgId) {
      return next(AppError.badRequest("Organization context is required."));
    }

    if (!canReadActivity(user)) {
      return next(AppError.forbidden("You do not have permission to view activities."));
    }

    const { entityType, entityId } = req.query;

    // Validate entityType enum if provided
    if (entityType && !Object.values(ActivityEntityType).includes(entityType as any)) {
      return res.status(400).json({
        success: false,
        error: "VALIDATION_ERROR",
        message: `Invalid entityType '${entityType}'. Allowed values: ${Object.values(ActivityEntityType).join(", ")}.`,
      });
    }

    // Validate foreign-key entity existence if both entityType and entityId are supplied
    if (entityType && entityId) {
      const exists = await checkEntityExists(entityType as ActivityEntityType, String(entityId), orgId);
      if (!exists) {
        return res.status(404).json({
          success: false,
          error: "NOT_FOUND",
          message: `Referenced ${entityType} not found in organization.`,
        });
      }
    }

    const activities = await prisma.activity.findMany({
      where: {
        organizationId: orgId,
        ...(entityType ? { entityType: entityType as ActivityEntityType } : {}),
        ...(entityId ? { entityId: String(entityId) } : {}),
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
      take: 50,
    });

const sanitized = activities.map((a) => ({
      ...a,
      message: sanitizeActivityMessage(a.message),
    }));

    return res.status(200).json(sanitized);
  } catch (error: any) {
    if (error instanceof Prisma.PrismaClientValidationError) {
      return res.status(400).json({
        success: false,
        error: "VALIDATION_ERROR",
        message: "Invalid query parameters provided for activities.",
      });
    }
    return next(error);
  }
};
    return next(error);
  }
};

router.get("/", getActivitiesHandler);
router.get("/get-activities", getActivitiesHandler);
router.get("/list", getActivitiesHandler);
router.get("/all", getActivitiesHandler);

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
    const orgId = user?.organizationId;

    if (!orgId) {
      return next(AppError.badRequest("Organization context is required."));
    }

    if (!canCreateActivity(user)) {
      return next(
        AppError.forbidden("You do not have permission to create activities.")
      );
    }

    const input = createActivitySchema.parse(req.body);

    // Validate foreign-key reference integrity for the target entity
    const exists = await checkEntityExists(input.entityType, input.entityId, orgId);
    if (!exists) {
      return res.status(404).json({
        success: false,
        error: "NOT_FOUND",
        message: `Referenced ${input.entityType} not found in organization.`,
      });
    }

    // Safely verify createdById exists in User table to prevent P2003 FK constraint crash
    let validCreatedById: string | null = null;
    if (user.userId) {
      try {
        const author = await prisma.user.findUnique({
          where: { id: user.userId },
          select: { id: true },
        });
        if (author) {
          validCreatedById = author.id;
        }
      } catch {
        validCreatedById = null;
      }
    }

    const activity = await prisma.activity.create({
      data: {
        organizationId: orgId,
        entityType: input.entityType,
        entityId: input.entityId,
        type: input.type,
        message: input.message,
        metadata: input.metadata,
        createdById: validCreatedById,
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
  } catch (error: any) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({
        success: false,
        error: "VALIDATION_ERROR",
        message: "Activity payload validation failed.",
        details: error.issues,
      });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2003") {
        return res.status(400).json({
          success: false,
          error: "FOREIGN_KEY_VIOLATION",
          message: "Operation failed due to a foreign key constraint.",
        });
      }
      if (error.code === "P2025") {
        return res.status(404).json({
          success: false,
          error: "NOT_FOUND",
          message: "Referenced entity record was not found.",
        });
      }
    }
    if (error instanceof Prisma.PrismaClientValidationError) {
      return res.status(400).json({
        success: false,
        error: "VALIDATION_ERROR",
        message: "Invalid activity data provided.",
      });
    }
    return next(error);
  }
};

router.post("/", createActivityHandler);
router.post("/create-activity", createActivityHandler);
router.post("/create", createActivityHandler);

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
      const orgId = user?.organizationId;

      if (!orgId) {
        return next(AppError.badRequest("Organization context is required."));
      }

      const input = activityTimelineSchema.parse(req.query);

      // Validate foreign key existence for timeline target entity
      const exists = await checkEntityExists(input.entityType, input.entityId, orgId);
      if (!exists) {
        return res.status(404).json({
          success: false,
          error: "NOT_FOUND",
          message: `Referenced ${input.entityType} not found in organization.`,
        });
      }

      const timeline = await getActivityTimeline(orgId, input);

      return res.status(200).json({
        success: true,
        ...timeline,
      });
    } catch (error: any) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: "VALIDATION_ERROR",
          message: "Timeline query validation failed.",
          details: error.issues,
        });
      }
      return next(error);
    }
  }
);

export default router;