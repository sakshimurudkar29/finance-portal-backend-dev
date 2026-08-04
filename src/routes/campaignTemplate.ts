import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";

export const campaignTemplateRouter = Router();

const createTemplateSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().optional(),
  channel: z.string().trim().min(1).max(50),
  budget: z.number().nonnegative().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"]).optional(),
});

const updateTemplateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().optional(),
  channel: z.string().trim().min(1).max(50).optional(),
  budget: z.number().nonnegative().optional(),
  status: z.enum(["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"]).optional(),
});

const idParamSchema = z.object({
  id: z.string().min(1),
});

/**
 * @openapi
 * /campaigns/templates:
 *   post:
 *     tags: [Campaigns]
 *     summary: Create a campaign template
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, channel]
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               channel:
 *                 type: string
 *                 example: EMAIL
 *               budget:
 *                 type: number
 *               status:
 *                 type: string
 *                 enum: [DRAFT, ACTIVE, PAUSED, COMPLETED]
 *     responses:
 *       201:
 *         description: Campaign template created
 */
campaignTemplateRouter.post("/", requireAuth, async (req, res, next) => {
  try {
    const input = createTemplateSchema.parse(req.body);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const template = await prisma.campaignTemplate.create({
      data: {
        organizationId,
        name: input.name,
        description: input.description ?? null,
        channel: input.channel,
        budget: input.budget ?? 0,
        status: input.status ?? "DRAFT",
      },
    });

    return res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /campaigns/templates:
 *   get:
 *     tags: [Campaigns]
 *     summary: List all campaign templates for the organization
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of campaign templates
 */
campaignTemplateRouter.get("/", requireAuth, async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const templates = await prisma.campaignTemplate.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    });

    return res.json(templates);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /campaigns/templates/{id}:
 *   get:
 *     tags: [Campaigns]
 *     summary: Get a single campaign template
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
 *         description: Campaign template found
 *       404:
 *         description: Campaign template not found
 */
campaignTemplateRouter.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const template = await prisma.campaignTemplate.findFirst({
      where: { id, organizationId },
    });

    if (!template) {
      return res.status(404).json({ success: false, message: "Campaign template not found" });
    }

    return res.json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /campaigns/templates/{id}:
 *   put:
 *     tags: [Campaigns]
 *     summary: Update a campaign template
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               name:
 *                 type: string
 *               description:
 *                 type: string
 *               channel:
 *                 type: string
 *               budget:
 *                 type: number
 *               status:
 *                 type: string
 *                 enum: [DRAFT, ACTIVE, PAUSED, COMPLETED]
 *     responses:
 *       200:
 *         description: Campaign template updated
 *       404:
 *         description: Campaign template not found
 */
campaignTemplateRouter.put("/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const input = updateTemplateSchema.parse(req.body);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.campaignTemplate.findFirst({
      where: { id, organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Campaign template not found" });
    }

    const updated = await prisma.campaignTemplate.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.channel !== undefined ? { channel: input.channel } : {}),
        ...(input.budget !== undefined ? { budget: input.budget } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });

    return res.json(updated);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /campaigns/templates/{id}:
 *   delete:
 *     tags: [Campaigns]
 *     summary: Delete a campaign template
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
 *         description: Campaign template deleted
 *       404:
 *         description: Campaign template not found
 */
campaignTemplateRouter.delete("/:id", requireAuth, async (req, res, next) => {
  try {
    const { id } = idParamSchema.parse(req.params);
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.campaignTemplate.findFirst({
      where: { id, organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Campaign template not found" });
    }

    await prisma.campaignTemplate.delete({ where: { id } });

    return res.json({ success: true, message: "Campaign template deleted" });
  } catch (err) {
    next(err);
  }
});
