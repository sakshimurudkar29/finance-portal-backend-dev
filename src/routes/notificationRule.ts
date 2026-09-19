import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const notificationRuleRouter = Router();

const createRuleSchema = z.object({
  name: z.string().min(1, "Name is required"),
  eventType: z.string().min(1, "eventType is required"),
  conditions: z.record(z.any()).default({}),
  actions: z.record(z.any()).default({}),
  enabled: z.boolean().default(true),
  priority: z.number().int().default(0),
});

const updateRuleSchema = z.object({
  name: z.string().min(1).optional(),
  eventType: z.string().min(1).optional(),
  conditions: z.record(z.any()).optional(),
  actions: z.record(z.any()).optional(),
  enabled: z.boolean().optional(),
  priority: z.number().int().optional(),
});

/**
 * @openapi
 * /api/notification-rules:
 *   get:
 *     tags: [Notifications]
 *     summary: List workspace notification rules
 *     security:
 *       - bearerAuth: []
 */
notificationRuleRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    let rules: any[] = [];
    try {
      rules = await (prisma as any).notificationRule.findMany({
        where: { organizationId: user.organizationId },
        orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      });
    } catch {
      rules = [];
    }

    return res.json({ rules });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notification-rules:
 *   post:
 *     tags: [Notifications]
 *     summary: Create a notification rule for workspace
 *     security:
 *       - bearerAuth: []
 */
notificationRuleRouter.post("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const input = createRuleSchema.parse(req.body);

    const rule = await (prisma as any).notificationRule.create({
      data: {
        organizationId: user.organizationId,
        name: input.name,
        eventType: input.eventType,
        conditions: input.conditions,
        actions: input.actions,
        enabled: input.enabled,
        priority: input.priority,
      },
    });

    return res.status(201).json({ rule });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notification-rules/{id}:
 *   patch:
 *     tags: [Notifications]
 *     summary: Update or toggle a notification rule
 *     security:
 *       - bearerAuth: []
 */
notificationRuleRouter.patch("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const input = updateRuleSchema.parse(req.body);

    const existing = await (prisma as any).notificationRule.findFirst({
      where: { id: req.params.id, organizationId: user.organizationId },
    });
    if (!existing) {
      return next(AppError.notFound("Notification rule not found"));
    }

    const updated = await (prisma as any).notificationRule.update({
      where: { id: req.params.id },
      data: input,
    });

    return res.json({ rule: updated });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notification-rules/{id}:
 *   delete:
 *     tags: [Notifications]
 *     summary: Delete a notification rule
 *     security:
 *       - bearerAuth: []
 */
notificationRuleRouter.delete("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const existing = await (prisma as any).notificationRule.findFirst({
      where: { id: req.params.id, organizationId: user.organizationId },
    });
    if (!existing) {
      return next(AppError.notFound("Notification rule not found"));
    }

    await (prisma as any).notificationRule.delete({
      where: { id: req.params.id },
    });

    return res.json({ success: true });
  } catch (err) {
    return next(err);
  }
});
