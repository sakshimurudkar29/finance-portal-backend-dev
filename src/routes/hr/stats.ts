import { Router } from "express";
import { prisma } from "../../lib/prisma";

export const hrStatsRouter = Router();

/**
 * @openapi
 * /hr/stats:
 *   get:
 *     tags: [HR]
 *     summary: Get HR statistics
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: HR statistics fetched successfully
 */
hrStatsRouter.get("/", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const employeeCount = await prisma.employee.count({
      where: {
        organizationId,
      },
    });

    const presentToday = await prisma.attendance.count({
      where: {
        attendanceDate: {
          gte: new Date(new Date().setHours(0, 0, 0, 0)),
          lte: new Date(new Date().setHours(23, 59, 59, 999)),
        },
      },
    });

    const pendingLeaves = await prisma.leaveRequest.count({
      where: {
        status: "PENDING",
      },
    });

    return res.json({
      employeeCount,
      presentToday,
      pendingLeaves,
    });
  } catch (err) {
    return next(err);
  }
});