<<<<<<< HEAD
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { generateRecommendations } from "../services/recommendationService";

export const recommendationRouter = Router();

/**
 * @openapi
 * /recommendations:
 *   get:
 *     tags: [Recommendations]
 *     summary: Generate strategic recommendations from organization data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Recommendation list
 */
recommendationRouter.get("/", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const role = req.user!.role;
    const [revenue, deals, marketing, expenses, inventory, employees, leaves, tasks] = await Promise.all([
      prisma.revenue.findMany({ where: { organizationId } }),
      prisma.deal.findMany({ where: { organizationId } }),
      prisma.marketingSpend.findMany({ where: { organizationId } }),
      prisma.expense.findMany({ where: { organizationId } }),
      prisma.inventory.findMany({ where: { organizationId } }),
      prisma.employee.findMany({ where: { organizationId } }).catch(() => []),
      prisma.leaveRequest.findMany({ where: { employee: { organizationId }, status: "PENDING" } }).catch(() => []),
      prisma.task.findMany({ where: { organizationId, status: { not: "DONE" } } }).catch(() => []),
    ]);

    const recommendations = generateRecommendations({
      revenue,
      deals,
      marketing,
      expenses,
      inventory,
      employees,
      leaves,
      tasks,
      role,
    });

    return res.json(recommendations);
  } catch (err) {
    return next(err);
  }
});
=======
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { generateRecommendations } from "../services/recommendationService";

export const recommendationRouter = Router();

/**
 * @openapi
 * /recommendations:
 *   get:
 *     tags: [Recommendations]
 *     summary: Generate strategic recommendations from organization data
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Recommendation list
 */
recommendationRouter.get("/", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const role = req.user!.role;
    const [revenue, deals, marketing, expenses, inventory, employees, leaves, tasks] = await Promise.all([
      prisma.revenue.findMany({ where: { organizationId } }),
      prisma.deal.findMany({ where: { organizationId } }),
      prisma.marketingSpend.findMany({ where: { organizationId } }),
      prisma.expense.findMany({ where: { organizationId } }),
      prisma.inventory.findMany({ where: { organizationId } }),
      prisma.employee.findMany({ where: { organizationId } }).catch(() => []),
      prisma.leaveRequest.findMany({ where: { employee: { organizationId }, status: "PENDING" } }).catch(() => []),
      prisma.task.findMany({ where: { organizationId, status: { not: "DONE" } } }).catch(() => []),
    ]);

    const recommendations = generateRecommendations({
      revenue,
      deals,
      marketing,
      expenses,
      inventory,
      employees,
      leaves,
      tasks,
      role,
    });

    return res.json(recommendations);
  } catch (err) {
    return next(err);
  }
});
>>>>>>> ba2fe54 (add Integration domain schema foundation)
