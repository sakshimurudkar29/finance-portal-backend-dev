import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";
import { createReminderSchema, snoozeReminderSchema, updateReminderSchema } from "../validators/reminder.validator";
import { notifyTaskAssigned } from "../services/notificationEvent.service";
import { buildActivity } from "../lib/activityLogger";

const router = Router();

const reminderListQuerySchema = z.object({
  status: z.enum(["PENDING", "SNOOZED", "COMPLETED", "SKIPPED"]).optional(),
  leadId: z.string().optional(),
  assignedToId: z.string().optional(),
});

async function logReminderActivity(
  organizationId: string,
  userId: string,
  reminder: { id: string; title: string; leadId: string | null },
  type: string,
  message: string,
  extraMetadata: Record<string, any> = {}
) {
  try {
    if (reminder.leadId) {
      const lead = await prisma.lead.findUnique({
        where: { id: reminder.leadId },
        select: { id: true },
      });
      if (lead) {
        await prisma.activity.create({
          data: buildActivity({
            organizationId,
            entityType: "LEAD",
            entityId: reminder.leadId,
            type,
            message,
            userId,
            metadata: { ...extraMetadata, reminderId: reminder.id, reminderTitle: reminder.title },
          }),
        });
        return;
      }
    }
    // Fallback: use reminder id as entity id
    await prisma.activity.create({
      data: buildActivity({
        organizationId,
        entityType: "LEAD",
        entityId: reminder.id,
        type,
        message,
        userId,
        metadata: { ...extraMetadata, reminderTitle: reminder.title, source: "reminder" },
      }),
    });
  } catch (e) {
    console.error("Failed to log reminder activity:", e);
  }
}

/**
 * @openapi
 * /reminders:
 *   post:
 *     tags:
 *       - Reminders
 *     summary: Create a new reminder
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - title
 *               - dueAt
 *             properties:
 *               title:
 *                 type: string
 *                 example: "Follow up with John"
 *               message:
 *                 type: string
 *                 nullable: true
 *                 example: "Call John about the new proposal"
 *               leadId:
 *                 type: string
 *                 nullable: true
 *                 example: null
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *                 example: null
 *               dueAt:
 *                 type: string
 *                 format: date-time
 *                 example: "2026-07-24T14:42:21.150Z"
 *               channel:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, BROWSER]
 *                 example: "EMAIL"
 *               recurrence:
 *                 type: string
 *                 enum: [NONE, DAILY, WEEKLY, MONTHLY, YEARLY]
 *                 example: "NONE"
 *               metadata:
 *                 type: object
 *                 example: {}
 *     responses:
 *       201:
 *         description: Reminder created successfully
 *       400:
 *         description: Validation error
 */
router.post("/", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const input = createReminderSchema.parse(req.body);

    if (input.assignedToId) {
      const assignee = await prisma.user.findFirst({
        where: { id: input.assignedToId, organizationId },
        select: { id: true },
      });

      if (!assignee) {
        return next(AppError.badRequest("Assignee not found in this organization"));
      }
    }

    if (input.leadId) {
      const lead = await prisma.lead.findFirst({
        where: { id: input.leadId, organizationId },
        select: { id: true },
      });

      if (!lead) {
        return next(AppError.notFound("Lead not found"));
      }
    }

    const reminder = await prisma.reminder.create({
      data: {
        organizationId,
        createdById: user.userId,
        title: String(input.title),
        message: input.message ? String(input.message) : null,
        leadId: input.leadId ? String(input.leadId) : null,
        assignedToId: input.assignedToId ? String(input.assignedToId) : null,
        dueAt: new Date(input.dueAt),
        channel: (input.channel ?? "BROWSER") as "EMAIL" | "WHATSAPP" | "BROWSER",
        recurrence: (input.recurrence ?? "NONE") as "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY",
        metadata: input.metadata ?? undefined,
      },
    });

   if (input.assignedToId && input.assignedToId !== user.userId) {
      await notifyTaskAssigned({
        organizationId,
        userId: String(input.assignedToId),
        taskId: reminder.id,
        taskTitle: String(input.title),
        message: `You have a new reminder: ${input.title}`,
        metadata: { reminderId: reminder.id, deepLink: `/reminders/${reminder.id}` },
      });
    }

    // Log timeline activity for reminder creation
    await logReminderActivity(
      organizationId,
      user.userId,
      { id: reminder.id, title: reminder.title, leadId: reminder.leadId },
      "REMINDER_CREATED",
      `Reminder created: "${reminder.title}"`,
      { channel: reminder.channel, recurrence: reminder.recurrence, dueAt: reminder.dueAt }
    );

    return res.status(201).json(reminder);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders:
 *   get:
 *     tags:
 *       - Reminders
 *     summary: List reminders with optional filters
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, SNOOZED, COMPLETED, SKIPPED]
 *         description: Filter by status
 *       - in: query
 *         name: leadId
 *         schema:
 *           type: string
 *         description: Filter by lead ID
 *       - in: query
 *         name: assignedToId
 *         schema:
 *           type: string
 *         description: Filter by assigned user ID
 *     responses:
 *       200:
 *         description: List of reminders
 */
router.get("/", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;
    const query = reminderListQuerySchema.parse(req.query);

    const reminders = await prisma.reminder.findMany({
      where: {
        organizationId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.leadId ? { leadId: query.leadId } : {}),
        ...(query.assignedToId ? { assignedToId: query.assignedToId } : {}),
      },
      orderBy: { dueAt: "asc" },
    });

    return res.status(200).json(reminders);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders/{id}:
 *   get:
 *     tags:
 *       - Reminders
 *     summary: Get a reminder by ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Reminder ID
 *     responses:
 *       200:
 *         description: Reminder details
 *       404:
 *         description: Reminder not found
 */
router.get("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;
    const reminder = await prisma.reminder.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!reminder) {
      return next(AppError.notFound("Reminder not found"));
    }

    return res.status(200).json(reminder);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders/{id}:
 *   patch:
 *     tags:
 *       - Reminders
 *     summary: Update a reminder
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Reminder ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title:
 *                 type: string
 *               message:
 *                 type: string
 *                 nullable: true
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *               dueAt:
 *                 type: string
 *                 format: date-time
 *               channel:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, BROWSER]
 *               recurrence:
 *                 type: string
 *                 enum: [NONE, DAILY, WEEKLY, MONTHLY, YEARLY]
 *               status:
 *                 type: string
 *                 enum: [PENDING, SNOOZED, COMPLETED, SKIPPED]
 *               metadata:
 *                 type: object
 *     responses:
 *       200:
 *         description: Reminder updated successfully
 *       404:
 *         description: Reminder not found
 */
router.patch("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;
    const input = updateReminderSchema.parse(req.body);

   const existing = await prisma.reminder.findFirst({
      where: { id, organizationId: user.organizationId! },
      select: { id: true, title: true, leadId: true, assignedToId: true },
    });

    if (!existing) {
      return next(AppError.notFound("Reminder not found"));
    }

    const reminder = await prisma.reminder.update({
      where: { id },
      data: {
        ...(input.title ? { title: input.title } : {}),
        ...(input.message !== undefined ? { message: input.message } : {}),
        ...(input.leadId !== undefined ? { leadId: input.leadId } : {}),
        ...(input.assignedToId !== undefined ? { assignedToId: input.assignedToId } : {}),
        ...(input.dueAt ? { dueAt: new Date(input.dueAt) } : {}),
        ...(input.channel ? { channel: input.channel } : {}),
        ...(input.recurrence ? { recurrence: input.recurrence } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
      },
    });

    // Notify new assignee if the reminder was (re)assigned to someone else
    if (
      input.assignedToId &&
      input.assignedToId !== existing.assignedToId &&
      input.assignedToId !== user.userId
    ) {
      await notifyTaskAssigned({
        organizationId: user.organizationId!,
        userId: input.assignedToId,
        taskId: reminder.id,
        taskTitle: reminder.title,
        message: `You were assigned the reminder: ${reminder.title}`,
        metadata: { reminderId: reminder.id, deepLink: `/reminders/${reminder.id}` },
      });
    }

    // Log timeline activity for reminder update
    await logReminderActivity(
      user.organizationId!,
      user.userId,
      { id: reminder.id, title: reminder.title, leadId: reminder.leadId },
      "REMINDER_UPDATED",
      `Reminder updated: "${reminder.title}"`,
      { changes: Object.keys(input) }
    );

    return res.status(200).json(reminder);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders/{id}:
 *   delete:
 *     tags:
 *       - Reminders
 *     summary: Delete a reminder
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Reminder ID
 *     responses:
 *       200:
 *         description: Reminder deleted successfully
 *       404:
 *         description: Reminder not found
 */
router.delete("/:id", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const existing = await prisma.reminder.findFirst({
      where: { id, organizationId: user.organizationId! },
      select: { id: true, title: true, leadId: true },
    });

    if (!existing) {
      return next(AppError.notFound("Reminder not found"));
    }

    // Log before delete
    await logReminderActivity(
      user.organizationId!,
      user.userId,
      existing,
      "REMINDER_DELETED",
      `Reminder deleted: "${existing.title}"`
    );

    await prisma.reminder.delete({ where: { id } });

    return res.status(200).json({ success: true });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders/{id}/snooze:
 *   patch:
 *     tags:
 *       - Reminders
 *     summary: Snooze a reminder
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Reminder ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - snoozedUntil
 *             properties:
 *               snoozedUntil:
 *                 type: string
 *                 format: date-time
 *     responses:
 *       200:
 *         description: Reminder snoozed successfully
 *       404:
 *         description: Reminder not found
 */
router.patch("/:id/snooze", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;
    const input = snoozeReminderSchema.parse(req.body);

    const reminder = await prisma.reminder.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!reminder) {
      return next(AppError.notFound("Reminder not found"));
    }

    const updated = await prisma.reminder.update({
      where: { id },
      data: {
        status: "SNOOZED",
        snoozedUntil: new Date(input.snoozedUntil),
      },
    });

    // Log timeline activity for reminder snooze
    await logReminderActivity(
      user.organizationId!,
      user.userId,
      { id: updated.id, title: updated.title, leadId: updated.leadId },
      "REMINDER_SNOOZED",
      `Reminder snoozed: "${updated.title}"`,
      { snoozedUntil: input.snoozedUntil }
    );

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders/{id}/complete:
 *   patch:
 *     tags:
 *       - Reminders
 *     summary: Mark a reminder as completed
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Reminder ID
 *     responses:
 *       200:
 *         description: Reminder completed successfully
 *       404:
 *         description: Reminder not found
 */
router.patch("/:id/complete", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const reminder = await prisma.reminder.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!reminder) {
      return next(AppError.notFound("Reminder not found"));
    }

    const updated = await prisma.reminder.update({
      where: { id },
      data: {
        status: "COMPLETED",
        completedAt: new Date(),
      },
    });

    // Log timeline activity for reminder completion
    await logReminderActivity(
      user.organizationId!,
      user.userId,
      { id: updated.id, title: updated.title, leadId: updated.leadId },
      "REMINDER_COMPLETED",
      `Reminder completed: "${updated.title}"`
    );

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /reminders/{id}/skip:
 *   patch:
 *     tags:
 *       - Reminders
 *     summary: Skip a reminder
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Reminder ID
 *     responses:
 *       200:
 *         description: Reminder skipped successfully
 *       404:
 *         description: Reminder not found
 */
router.patch("/:id/skip", async (req, res, next) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    const reminder = await prisma.reminder.findFirst({
      where: { id, organizationId: user.organizationId! },
    });

    if (!reminder) {
      return next(AppError.notFound("Reminder not found"));
    }

    const updated = await prisma.reminder.update({
      where: { id },
      data: {
        status: "SKIPPED",
      },
    });

    // Log timeline activity for reminder skip
    await logReminderActivity(
      user.organizationId!,
      user.userId,
      { id: updated.id, title: updated.title, leadId: updated.leadId },
      "REMINDER_SKIPPED",
      `Reminder skipped: "${updated.title}"`
    );

    return res.status(200).json(updated);
  } catch (err) {
    return next(err);
  }
});

export const reminderRouter = router;
