import express from "express";
import {prisma} from "../lib/prisma";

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
        select: { id: true, name: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  res.json(activities);
});

export default router;