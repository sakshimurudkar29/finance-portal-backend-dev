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
 *     summary: Create Activity
 *     tags: [Activities]
 *     responses:
 *       201:
 *         description: Activity created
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