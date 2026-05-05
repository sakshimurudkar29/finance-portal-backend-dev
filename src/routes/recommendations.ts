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
    const [revenue, deals, marketing, expenses, inventory] = await Promise.all([
      prisma.revenue.findMany({ where: { organizationId } }),
      prisma.deal.findMany({ where: { organizationId } }),
      prisma.marketingSpend.findMany({ where: { organizationId } }),
      prisma.expense.findMany({ where: { organizationId } }),
      prisma.inventory.findMany({ where: { organizationId } }),
    ]);

    const recommendations = generateRecommendations({
      revenue,
      deals,
      marketing,
      expenses,
      inventory,
    });

    return res.json(recommendations);
  } catch (err) {
    return next(err);
  }
});
