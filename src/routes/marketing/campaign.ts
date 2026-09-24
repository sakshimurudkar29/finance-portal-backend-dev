import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { ingestNotificationEvent } from "../../services/notification/eventIngestion.service";
import { logger } from "../../shared/logger";

export const campaignRouter = Router();

const createCampaignSchema = z.object({
  name: z.string(),
  budget: z.number(),
  channel: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  status: z.enum([
    "DRAFT",
    "ACTIVE",
    "PAUSED",
    "COMPLETED",
  ]),
});

const updateCampaignSchema = z.object({
  name: z.string().optional(),
  budget: z.number().optional(),
  channel: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  status: z
    .enum([
      "DRAFT",
      "ACTIVE",
      "PAUSED",
      "COMPLETED",
    ])
    .optional(),
});


/**
 * @openapi
 * /marketing/campaigns/create:
 *   post:
 *     tags: [Marketing]
 *     summary: Create campaign
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               budget:
 *                 type: number
 *               channel:
 *                 type: string
 *               startDate:
 *                 type: string
 *               endDate:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [DRAFT, ACTIVE, PAUSED, COMPLETED]
 *     responses:
 *       201:
 *         description: Campaign created successfully
 */
campaignRouter.post("/create", async (req, res, next) => {
  try {
    const input = createCampaignSchema.parse(req.body);

    const campaign = await prisma.campaign.create({
      data: {
        organizationId: req.user!.organizationId!,
        name: input.name,
        budget: input.budget,
        channel: input.channel,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        status: input.status,
      },
    });

    return res.status(201).json(campaign);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /marketing/campaigns:
 *   get:
 *     tags: [Marketing]
 *     summary: Get all campaigns
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Campaigns fetched successfully
 */
campaignRouter.get("/", async (req, res, next) => {
  try {
    const campaigns = await prisma.campaign.findMany({
      where: {
        organizationId: req.user!.organizationId!,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(campaigns);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /marketing/campaigns/{id}:
 *   get:
 *     tags: [Marketing]
 *     summary: Get campaign by id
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
 *         description: Campaign fetched successfully
 *       404:
 *         description: Campaign not found
 */
campaignRouter.get("/:id", async (req, res, next) => {
  try {
    const campaign = await prisma.campaign.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        message: "Campaign not found",
      });
    }

    return res.json(campaign);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /marketing/campaigns/{id}:
 *   patch:
 *     tags: [Marketing]
 *     summary: Update campaign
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
 *         description: Campaign updated successfully
 */
campaignRouter.patch("/:id", async (req, res, next) => {
  try {
    const input = updateCampaignSchema.parse(req.body);

    const campaign = await prisma.campaign.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        message: "Campaign not found",
      });
    }

    const updatedCampaign =
      await prisma.campaign.update({
        where: {
          id: req.params.id,
        },
        data: {
          ...(input.name && { name: input.name }),
          ...(input.budget && { budget: input.budget }),
          ...(input.channel && { channel: input.channel }),
          ...(input.startDate && {
            startDate: new Date(input.startDate),
          }),
          ...(input.endDate && {
            endDate: new Date(input.endDate),
          }),
          ...(input.status && {
            status: input.status,
          }),
        },
      });

    const previousStatus = campaign.status;
    const newStatus = updatedCampaign.status;

    if (previousStatus !== "ACTIVE" && newStatus === "ACTIVE") {
      await ingestNotificationEvent({
        eventId: `campaign-launched-${updatedCampaign.id}-${Date.now()}`,
        organizationId: req.user!.organizationId!,
        eventType: "MARKETING.CAMPAIGN_LAUNCHED",
        aggregateType: "MARKETING",
        aggregateId: updatedCampaign.id,
        idempotencyKey: `campaign-launched-${req.user!.organizationId!}-${updatedCampaign.id}`,
        actor: {
          id: req.user!.userId,
          name: (req.user as any)?.name || (req.user as any)?.email,
        },
        payload: {
          campaignId: updatedCampaign.id,
          name: updatedCampaign.name,
          budget: updatedCampaign.budget,
          channel: updatedCampaign.channel,
          status: updatedCampaign.status,
        },
        priority: "normal",
        deepLink: "/marketing",
      }).catch((err) => logger.warn({ err: err?.message }, "Failed to ingest CAMPAIGN_LAUNCHED notification"));
    } else if (previousStatus !== "COMPLETED" && newStatus === "COMPLETED") {
      await ingestNotificationEvent({
        eventId: `campaign-completed-${updatedCampaign.id}-${Date.now()}`,
        organizationId: req.user!.organizationId!,
        eventType: "MARKETING.CAMPAIGN_COMPLETED",
        aggregateType: "MARKETING",
        aggregateId: updatedCampaign.id,
        idempotencyKey: `campaign-completed-${req.user!.organizationId!}-${updatedCampaign.id}`,
        actor: {
          id: req.user!.userId,
          name: (req.user as any)?.name || (req.user as any)?.email,
        },
        payload: {
          campaignId: updatedCampaign.id,
          name: updatedCampaign.name,
          budget: updatedCampaign.budget,
          channel: updatedCampaign.channel,
          status: updatedCampaign.status,
        },
        priority: "normal",
        deepLink: "/marketing",
      }).catch((err) => logger.warn({ err: err?.message }, "Failed to ingest CAMPAIGN_COMPLETED notification"));
    }

    return res.json(updatedCampaign);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /marketing/campaigns/{id}:
 *   delete:
 *     tags: [Marketing]
 *     summary: Delete campaign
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
 *         description: Campaign deleted successfully
 */
campaignRouter.delete("/:id", async (req, res, next) => {
  try {
    const campaign = await prisma.campaign.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        message: "Campaign not found",
      });
    }

    await prisma.campaign.delete({
      where: {
        id: req.params.id,
      },
    });

    return res.json({
      message: "Campaign deleted successfully",
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /marketing/campaigns/{id}/performance:
 *   get:
 *     tags: [Marketing]
 *     summary: Get campaign performance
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
 *         description: Campaign performance fetched successfully
 *       404:
 *         description: Campaign not found
 */
campaignRouter.get("/:id/performance", async (req, res, next) => {
  try {
    const campaign = await prisma.campaign.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        message: "Campaign not found",
      });
    }

    const spend = await prisma.marketingSpend.aggregate({
      where: {
        organizationId: req.user!.organizationId!,
        campaign: campaign.name,
      },
      _sum: {
        amount: true,
      },
    });

    const totalSpent = spend._sum.amount || 0;

    return res.json({
      campaignId: campaign.id,
      campaignName: campaign.name,
      budget: campaign.budget,
      spent: totalSpent,
      remaining: campaign.budget - totalSpent,
    });
  } catch (err) {
    next(err);
  }
});