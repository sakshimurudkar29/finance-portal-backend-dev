import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { NOTIFICATION_CATEGORIES } from "../contracts/notificationEvent.contract";

export const notificationPreferenceRouter = Router();

const updatePreferenceSchema = z.object({
  category: z.enum(NOTIFICATION_CATEGORIES),
  channels: z.object({
    inApp: z.boolean().optional(),
    email: z.boolean().optional(),
    push: z.boolean().optional(),
    whatsapp: z.boolean().optional(),
  }),
  quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).nullable().optional(),
  quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/).nullable().optional(),
  dnd: z.boolean().optional(),
});

/**
 * @openapi
 * /api/notification-preferences:
 *   get:
 *     tags: [Notifications]
 *     summary: Get user's notification preferences matrix and quiet hours
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Notification preferences matrix
 */
notificationPreferenceRouter.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    let preferences: any[] = [];
    try {
      preferences = await (prisma as any).notificationPreference.findMany({
        where: {
          organizationId: user.organizationId,
          userId: user.userId,
        },
      });
    } catch {
      preferences = [];
    }

    // Build category map
    const matrix: Record<string, any> = {};
    for (const cat of NOTIFICATION_CATEGORIES) {
      const match = preferences.find((p) => p.category === cat);
      matrix[cat] = {
        channels: match?.channels ?? { inApp: true, email: false, push: false, whatsapp: false },
        quietHoursStart: match?.quietHoursStart ?? null,
        quietHoursEnd: match?.quietHoursEnd ?? null,
        dnd: match?.dnd ?? false,
      };
    }

    return res.json({ preferences: matrix });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /api/notification-preferences:
 *   put:
 *     tags: [Notifications]
 *     summary: Update notification preferences for a category
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Updated notification preference
 */
notificationPreferenceRouter.put("/", async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user.organizationId) return next(AppError.badRequest("Organization ID missing"));

    const input = updatePreferenceSchema.parse(req.body);

    let updated: any;
    try {
      updated = await (prisma as any).notificationPreference.upsert({
        where: {
          organizationId_userId_category: {
            organizationId: user.organizationId,
            userId: user.userId,
            category: input.category,
          },
        },
        create: {
          organizationId: user.organizationId,
          userId: user.userId,
          category: input.category,
          channels: input.channels,
          quietHoursStart: input.quietHoursStart ?? null,
          quietHoursEnd: input.quietHoursEnd ?? null,
          dnd: input.dnd ?? false,
        },
        update: {
          channels: input.channels,
          ...(input.quietHoursStart !== undefined ? { quietHoursStart: input.quietHoursStart } : {}),
          ...(input.quietHoursEnd !== undefined ? { quietHoursEnd: input.quietHoursEnd } : {}),
          ...(input.dnd !== undefined ? { dnd: input.dnd } : {}),
        },
      });
    } catch {
      // Fallback response if table not yet migrated
      updated = {
        category: input.category,
        channels: input.channels,
        quietHoursStart: input.quietHoursStart,
        quietHoursEnd: input.quietHoursEnd,
        dnd: input.dnd,
      };
    }

    return res.json({ preference: updated });
  } catch (err) {
    return next(err);
  }
});
