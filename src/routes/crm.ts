import { Router } from "express";
import { prisma } from "../lib/prisma";
import { DealStage, TaskStatus } from "@prisma/client"; 
import { z } from "zod"; 

export const crmRouter = Router();

const aiContextQuerySchema = z.object({
  includeClosedDeals: z
    .enum(["true", "false"])
    .optional()
    .transform((val) => val === "true"),
});

/**
 * @openapi
 * /crm/search:
 *   get:
 *     tags: [CRM]
 *     summary: Global CRM search across leads, deals, contacts, and companies
 *     description: Search across multiple CRM entities using a single query string. Returns top matches from leads, deals, contacts, and companies.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: q
 *         required: true
 *         schema:
 *           type: string
 *         description: Search keyword (name, email, phone, company, etc.)
 *     responses:
 *       200:
 *         description: Search results fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 results:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       type:
 *                         type: string
 *                         enum: [lead, deal, contact, company]
 *                         example: lead
 *                       data:
 *                         type: object
 *                         description: Matched entity data
 *       400:
 *         description: Query is required or organization missing
 *       401:
 *         description: Unauthorized
 */
crmRouter.get("/search", async (req, res, next) => {
  try {
    const user = req.user!;
    const { q } = req.query;

    if (!user.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    if (!q || typeof q !== "string") {
      return res.status(400).json({ message: "Query is required" });
    }

    const organizationId = user.organizationId;

    const [leads, deals, contacts, companies] = await Promise.all([
      prisma.lead.findMany({
        where: {
          organizationId,
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
            { company: { contains: q, mode: "insensitive" } },
          ],
        },
        take: 5,
      }),

      prisma.deal.findMany({
        where: {
          organizationId,
          name: { contains: q, mode: "insensitive" },
        },
        take: 5,
      }),

      prisma.contact.findMany({
        where: {
          organizationId,
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q, mode: "insensitive" } },
          ],
        },
        take: 5,
      }),

      prisma.company.findMany({
        where: {
          organizationId,
          name: { contains: q, mode: "insensitive" },
        },
        take: 5,
      }),
    ]);

    const results = [
      ...leads.map((l) => ({ type: "lead", data: l })),
      ...deals.map((d) => ({ type: "deal", data: d })),
      ...contacts.map((c) => ({ type: "contact", data: c })),
      ...companies.map((c) => ({ type: "company", data: c })),
    ];

    return res.json({ results });
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /crm/ai-context:
 *   get:
 *     tags: [CRM]
 *     summary: Get AI context summary
 *     description: Returns lead count, pipeline value, and overdue tasks for the organization.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: includeClosedDeals
 *         required: false
 *         schema:
 *           type: string
 *           enum: [true, false]
 *         description: Include WON, LOST, DEAD deals in pipeline calculation
 *     responses:
 *       200:
 *         description: AI context fetched successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 leadCount:
 *                   type: integer
 *                   example: 120
 *                 pipelineValue:
 *                   type: number
 *                   example: 450000
 *                 overdueTasks:
 *                   type: integer
 *                   example: 8
 *       400:
 *         description: Invalid query params
 *       401:
 *         description: Unauthorized
 */
crmRouter.get("/ai-context", async (req, res, next) => {
  try {
    if (!req.user?.organizationId) {
      return res.status(400).json({ message: "Organization missing" });
    }

    const organizationId = req.user.organizationId;

    //validation
    const { includeClosedDeals = false } = aiContextQuerySchema.parse(req.query);

    const now = new Date();

    //Dynamic pipeline filter
    const dealFilter = includeClosedDeals
      ? {}
      : {
          stage: {
            notIn: [DealStage.WON, DealStage.LOST, DealStage.DEAD],
          },
        };

    const [leadCount, pipelineAgg, overdueTasks] = await Promise.all([
      // Lead count
      prisma.lead.count({
        where: { organizationId },
      }),

      // Pipeline value
      prisma.deal.aggregate({
        where: {
          organizationId,
          ...dealFilter,
        },
        _sum: { amount: true },
      }),

      // Overdue tasks
      prisma.task.count({
        where: {
          organizationId,
          dueDate: { lt: now },
          status: { not: TaskStatus.DONE },
        },
      }),
    ]);

    return res.json({
      leadCount,
      pipelineValue: pipelineAgg._sum.amount || 0,
      overdueTasks,
    });

  } catch (err) {
    return next(err);
  }
});