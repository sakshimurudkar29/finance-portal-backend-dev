import express from "express";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { canCreateActivity } from "../services/permissionService";
import { createActivitySchema } from "../validators/activity.validator";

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
router.get("/get-activities", async (req: any, res) => {
  const { entityType, entityId } = req.query;
  const orgId = req.user.organizationId;

  const activities = await prisma.activity.findMany({
    where: {
      organizationId: orgId,
      ...(entityType && entityId
        ? { entityType, entityId }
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

  res.json(activities);
});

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
router.post("/create-activity", async (req: any, res, next) => {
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
      data: activity,
    });
  } catch (error) {
    return next(error);
  }
});

export default router;