// src/services/reminderEngine.service.ts
// Smart Reminder & Follow-up Engine
// Handles: recurring reminder scheduling, escalation logic, notification channel dispatch

import { prisma } from "../lib/prisma";
import { createNotification } from "./notification.service";
import { sendEmail } from "./emailService";
import { logger } from "../shared/logger";

type ReminderChannel = "EMAIL" | "WHATSAPP" | "BROWSER";
type ReminderRecurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
type ReminderStatus = "PENDING" | "SNOOZED" | "COMPLETED" | "SKIPPED";
type FollowUpStatus = "PENDING" | "SCHEDULED" | "COMPLETED" | "MISSED" | "ESCALATED";

/**
 * Calculates the next due date based on recurrence pattern
 */
function calculateNextDueDate(from: Date, recurrence: ReminderRecurrence): Date | null {
  if (recurrence === "NONE") return null;

  const next = new Date(from);
  switch (recurrence) {
    case "DAILY":
      next.setDate(next.getDate() + 1);
      break;
    case "WEEKLY":
      next.setDate(next.getDate() + 7);
      break;
    case "MONTHLY":
      next.setMonth(next.getMonth() + 1);
      break;
    case "YEARLY":
      next.setFullYear(next.getFullYear() + 1);
      break;
  }
  return next;
}

/**
 * Sends a notification through the specified channel
 */
async function dispatchNotification(
  orgId: string,
  userId: string,
  reminderId: string,
  title: string,
  message: string,
  channel: ReminderChannel,
  assignedToEmail?: string | null,
): Promise<void> {
  // Always create in-app notification (BROWSER channel)
  if (channel === "BROWSER" || channel === "EMAIL" || channel === "WHATSAPP") {
    try {
      await createNotification({
        organizationId: orgId,
        userId,
        title,
        message,
        type: "INFO",
        priority: "reminder",
        category: "TASK",
        action: "REMINDER",
        entityType: "TASK",
        entityId: reminderId,
        deepLink: `/reminders/${reminderId}`,
        metadata: { reminderId, source: "REMINDER_ENGINE" },
      });
    } catch (err) {
      logger.error({ err, reminderId }, "Failed to create in-app notification for reminder");
    }
  }

  // EMAIL channel
  if (channel === "EMAIL" && assignedToEmail) {
    try {
      await sendEmail({
        to: assignedToEmail,
        subject: `📌 Reminder: ${title}`,
        body: `
          <h2>Reminder</h2>
          <p><strong>${title}</strong></p>
          <p>${message || "No additional details."}</p>
          <hr />
          <p style="color: #666; font-size: 12px;">Zyoris Smart Reminder Engine</p>
        `,
      });
    } catch (err) {
      logger.error({ err, reminderId }, "Failed to send email notification for reminder");
    }
  }

  // WHATSAPP channel - dispatch via existing WhatsApp infrastructure
 if (channel === "WHATSAPP") {
    try {
      // The WhatsApp module listens for notifications and sends messages
      // Create a high-priority notification that the WhatsApp service picks up
      await createNotification({
        organizationId: orgId,
        userId,
        title: `🔔 ${title}`,
        message: message || "Reminder notification",
        type: "INFO",
        priority: "reminder",
        category: "TASK",
        action: "REMINDER",
        entityType: "TASK",
        entityId: reminderId,
        deepLink: `/reminders/${reminderId}`,
        metadata: {
          reminderId,
          source: "REMINDER_ENGINE",
          requiresWhatsApp: true,
        },
      });
    } catch (err) {
      logger.error({ err, reminderId }, "Failed to dispatch WhatsApp notification for reminder");
    }
  }
}

/**
 * Processes a single reminder:
 * - Marks overdue reminders that should fire
 * - Sends notifications through appropriate channels
 * - Creates recurring reminder if configured
 * - Escalates if reminder is missed/overdue beyond threshold
 */
async function processReminder(reminder: {
  id: string;
  organizationId: string;
  createdById: string;
  assignedToId: string | null;
  leadId: string | null;
  title: string;
  message: string | null;
  dueAt: Date;
  status: ReminderStatus;
  channel: ReminderChannel;
  recurrence: ReminderRecurrence;
  snoozedUntil: Date | null;
  metadata: any;
}): Promise<void> {
  const now = new Date();

  // Skip if snoozed and snooze time hasn't passed yet
  if (reminder.status === "SNOOZED" && reminder.snoozedUntil && reminder.snoozedUntil > now) {
    return;
  }

  // Only process PENDING or SNOOZED (where snooze has expired) reminders
  if (reminder.status !== "PENDING" && reminder.status !== "SNOOZED") {
    return;
  }

  // Check if reminder is due (current time >= dueAt)
  if (now < reminder.dueAt) {
    return;
  }

  const targetUserId = reminder.assignedToId || reminder.createdById;

  // Fetch user for channel dispatch (email)
  const user = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { email: true },
  });

  // Fire the notification
  await dispatchNotification(
    reminder.organizationId,
    targetUserId,
    reminder.id,
    reminder.title,
    reminder.message || "Your reminder is due.",
    reminder.channel,
    user?.email,
  );

  // Handle recurring reminders
  if (reminder.recurrence !== "NONE") {
    const nextDueAt = calculateNextDueDate(reminder.dueAt, reminder.recurrence);

    if (nextDueAt) {
      // Complete current reminder
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "COMPLETED",
          completedAt: now,
        },
      });

      // Create next recurrence
      await prisma.reminder.create({
        data: {
          organizationId: reminder.organizationId,
          leadId: reminder.leadId,
          assignedToId: reminder.assignedToId,
          createdById: reminder.createdById,
          title: reminder.title,
          message: reminder.message,
          dueAt: nextDueAt,
          status: "PENDING",
          channel: reminder.channel,
          recurrence: reminder.recurrence,
          metadata: {
            ...(typeof reminder.metadata === "object" && reminder.metadata !== null
              ? reminder.metadata
              : {}),
            parentReminderId: reminder.id,
            source: "RECURRING",
          },
        },
      });
    } else {
      // No next date — complete it
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "COMPLETED",
          completedAt: now,
        },
      });
    }
  } else {
    // Non-recurring: mark as completed after firing
    await prisma.reminder.update({
      where: { id: reminder.id },
      data: {
        status: "COMPLETED",
        completedAt: now,
      },
    });
  }
}

/**
 * Lead Follow-up Escalation Logic
 * Escalates follow-ups that are:
 * - MISSED (past nextFollowUpAt without being completed)
 * - Overdue by more than 24 hours → escalate to MANAGER/ADMIN
 */
async function processFollowUpEscalation(): Promise<void> {
  const now = new Date();
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  // Find follow-ups that are past their nextFollowUpAt and still PENDING/SCHEDULED
  const overdueFollowUps = await prisma.leadFollowUp.findMany({
    where: {
      nextFollowUpAt: { lte: now },
      status: { in: ["PENDING", "SCHEDULED"] },
    },
    include: {
      lead: {
        select: {
          name: true,
          organizationId: true,
          assignedToId: true,
        },
      },
      assignedTo: {
        select: {
          email: true,
          name: true,
        },
      },
    },
  });

  for (const followUp of overdueFollowUps) {
    const isOverdueBy24h = followUp.nextFollowUpAt && followUp.nextFollowUpAt <= twentyFourHoursAgo;
    const newStatus: FollowUpStatus = isOverdueBy24h ? "MISSED" : "MISSED";

    await prisma.leadFollowUp.update({
      where: { id: followUp.id },
      data: {
        status: newStatus,
        metadata: {
          ...(typeof followUp.metadata === "object" && followUp.metadata !== null
            ? followUp.metadata
            : {}),
          escalatedAt: now.toISOString(),
          reason: isOverdueBy24h ? "Overdue by more than 24 hours" : "Past next follow-up date",
        },
      },
    });

  // Notify the assigned user
    if (followUp.assignedToId) {
      await createNotification({
        organizationId: followUp.organizationId,
        userId: followUp.assignedToId,
        title: "⚠️ Follow-up Missed",
        message: `Follow-up "${followUp.title || "Untitled"}" for lead "${followUp.lead?.name}" is overdue.`,
        type: "WARNING",
        priority: "critical",
        category: "LEAD",
        action: "REMINDER",
        entityType: "LEAD",
        entityId: followUp.leadId,
        metadata: {
          leadFollowUpId: followUp.id,
          source: "FOLLOW_UP_ESCALATION",
        },
      });
    }

    // Escalate to admin if overdue by 24h+
    if (isOverdueBy24h) {
      // Mark as escalated
      await prisma.leadFollowUp.update({
        where: { id: followUp.id },
        data: { status: "ESCALATED" },
      });

      // Find org admins to notify
      const adminRole = await prisma.role.findUnique({ where: { name: "ADMIN" } });
      if (adminRole) {
        const admins = await prisma.user.findMany({
          where: {
            organizationId: followUp.organizationId,
            roleId: adminRole.id,
          },
          select: { id: true },
        });

        for (const admin of admins) {
          await createNotification({
            organizationId: followUp.organizationId,
            userId: admin.id,
            title: "🚨 Escalated Follow-up",
            message: `Follow-up "${followUp.title || "Untitled"}" for lead "${followUp.lead?.name}" has been escalated after 24h.`,
            type: "WARNING",
            priority: "critical",
            category: "LEAD",
            action: "UPDATED",
            entityType: "LEAD",
            entityId: followUp.leadId,
            metadata: {
              leadFollowUpId: followUp.id,
              source: "FOLLOW_UP_ESCALATION",
              escalated: true,
            },
          });
        }
      }

      // Also send email to assigned user
      if (followUp.assignedTo?.email) {
        try {
          await sendEmail({
            to: followUp.assignedTo.email,
            subject: "🚨 Escalated: Follow-up Overdue",
            body: `
              <h2>Follow-up Escalated</h2>
              <p><strong>Lead:</strong> ${followUp.lead?.name}</p>
              <p><strong>Follow-up:</strong> ${followUp.title || "Untitled"}</p>
              <p><strong>Status:</strong> Escalated (overdue by 24+ hours)</p>
              <p>Please review and take action immediately.</p>
              <hr />
              <p style="color: #666; font-size: 12px;">Zyoris Smart Reminder Engine</p>
            `,
          });
        } catch (err) {
          logger.error({ err, followUpId: followUp.id }, "Failed to send escalation email");
        }
      }
    }
  }
}

/**
 * Main engine tick - runs on cron schedule
 * 1. Processes all due reminders
 * 2. Checks for follow-up escalations
 */
export async function runReminderEngine(): Promise<void> {
  logger.info("Reminder engine tick started");

  try {
    // Step 1: Process all PENDING/SNOOZED reminders that are due
    const dueReminders = await prisma.reminder.findMany({
      where: {
        status: { in: ["PENDING", "SNOOZED"] },
        dueAt: { lte: new Date() },
      },
    });

    logger.info({ count: dueReminders.length }, "Processing due reminders");

    for (const reminder of dueReminders) {
      try {
        await processReminder(reminder);
      } catch (err) {
        logger.error({ err, reminderId: reminder.id }, "Failed to process reminder");
      }
    }

    // Step 2: Process follow-up escalations
    await processFollowUpEscalation();

    logger.info("Reminder engine tick completed");
  } catch (err) {
    logger.error({ err }, "Reminder engine tick failed");
  }
}

