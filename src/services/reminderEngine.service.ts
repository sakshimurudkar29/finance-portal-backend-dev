// src/services/reminderEngine.service.ts
// Smart Reminder & Follow-up Engine
// Handles: recurring reminder scheduling, escalation logic, notification channel dispatch

import { Prisma } from "@prisma/client";
import crypto, { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { createNotification } from "./notification.service";
import { sendEmail } from "./emailService";
import { logger } from "../shared/logger";
import { DomainEventService } from "./domainEvent.service";
import { ingestNotificationEvent } from "./notification/eventIngestion.service";
import { NotificationEventEnvelope } from "../contracts/notificationEvent.contract";

type ReminderChannel = "EMAIL" | "WHATSAPP" | "BROWSER";
type ReminderRecurrence = "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
type ReminderStatus = "PENDING" | "SNOOZED" | "COMPLETED" | "SKIPPED";
type FollowUpStatus = "PENDING" | "SCHEDULED" | "COMPLETED" | "MISSED" | "ESCALATED";

const WORKER_ID = `worker-${process.pid}-${randomUUID().slice(0, 8)}`;
const LEASE_DURATION_MS = 2 * 60 * 1000; // 2 minutes
const CANDIDATE_BATCH_LIMIT = 25;
const MAX_RETRY_ATTEMPTS = 3;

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
 * Computes a deterministic SHA256 deduplication key for a reminder notification.
 * Stable across retries and does not use Date.now().
 */
export function computeStableDedupKey(orgId: string, userId: string, reminderId: string): string {
  return crypto
    .createHash("sha256")
    .update(`reminder:${orgId}:${userId}:${reminderId}`)
    .digest("hex");
}

/**
 * Computes an aggregation group key for reminders per organization, user, and date bucket.
 */
export function computeReminderGroupKey(orgId: string, userId: string, dateBucket?: string): string {
  const bucket = dateBucket || new Date().toISOString().slice(0, 10);
  return `reminder:${orgId}:${userId}:${bucket}`;
}

/**
 * Calculates exponential retry delay in milliseconds:
 * attempt 1 -> 2000ms (2s)
 * attempt 2 -> 4000ms (4s)
 * attempt 3 -> 8000ms (8s)
 */
export function calculateRetryDelayMs(attempts: number): number {
  return Math.pow(2, attempts) * 1000;
}

/**
 * Classifies an error as transient (retryable) or permanent (terminal).
 * Conservative approach: network drops, SMTP timeouts, connection resets, 5xx server errors,
 * rate limits, and temporary database pool exhaustion are treated as transient.
 * Client errors, validation faults, missing recipients, invalid email addresses, and
 * deleted/completed source entities are treated as permanent.
 */
export function isTransientError(error: unknown): boolean {
  if (!error) return false;

  const message = error instanceof Error ? error.message : String(error);
  const code = (error as any)?.code || (error as any)?.name || "";

  // 1. Permanent patterns: invalid recipient, bad address, schema validation error
  const permanentPatterns = [
    /invalid recipient/i,
    /user not found/i,
    /recipient.*rejected/i,
    /invalid email/i,
    /validation error/i,
    /zoderror/i,
    /550/i, // SMTP mailbox unavailable / not found
    /551/i, // SMTP user not local
    /552/i, // SMTP exceeded storage allocation
    /553/i, // SMTP mailbox name invalid
    /554/i, // SMTP transaction failed permanent
    /unsupported channel/i,
    /source.*deleted/i,
    /source.*completed/i,
  ];

  for (const pattern of permanentPatterns) {
    if (pattern.test(message) || pattern.test(code)) {
      return false;
    }
  }

  // 2. Transient patterns: network drops, timeouts, connection issues, 5xx, rate limits
  const transientPatterns = [
    /econnreset/i,
    /etimedout/i,
    /econnrefused/i,
    /ehostunreach/i,
    /enotfound/i,
    /timed? ?out/i,
    /network/i,
    /connection closed/i,
    /connection pool timeout/i,
    /deadlock/i,
    /serialization failure/i,
    /socket/i,
    /rate limit/i,
    /429/i,
    /502/i,
    /503/i,
    /504/i,
    /P1001/i, // Prisma: Can't reach database server
    /P1002/i, // Prisma: Database server was reached but timed out
    /P1008/i, // Prisma: Operations timed out
    /P1017/i, // Prisma: Server has closed the connection
    /P2034/i, // Prisma: Transaction failed due to write conflict or deadlock
    /smtp/i,
  ];

  for (const pattern of transientPatterns) {
    if (pattern.test(message) || pattern.test(code)) {
      return true;
    }
  }

  // 3. Conservative fallback: treat unknown errors as transient so temporary hiccups can retry
  return true;
}

/**
 * Sends a notification through the specified channel, routing through BE-1 event ingestion.
 * BE-1 handles recipient resolution, preferences, quiet hours, and dedup/groupKey aggregation.
 */
async function dispatchNotification(
  orgId: string,
  userId: string,
  reminderId: string,
  title: string,
  message: string,
  channel: ReminderChannel,
  assignedToEmail?: string | null,
  stage?: string,
): Promise<void> {
  const dedupKey = computeStableDedupKey(orgId, userId, reminderId);
  const groupKey = computeReminderGroupKey(orgId, userId);

  // 1. Ingest into BE-1 notification pipeline
  const envelope: NotificationEventEnvelope = {
    eventId: `evt_${randomUUID()}`,
    organizationId: orgId,
    eventType: "TASK.DUE_SOON",
    aggregateType: "TASK",
    aggregateId: reminderId,
    idempotencyKey: dedupKey,
    targetRecipients: {
      userIds: [userId],
    },
    priority: "normal",
    payload: {
      title,
      message,
      reminderId,
      channel,
      source: "REMINDER_ENGINE",
      stage: stage || "DUE",
      requiresWhatsApp: channel === "WHATSAPP",
    },
    deepLink: `/reminders/${reminderId}`,
    dedupKey,
    groupKey,
    timestamp: new Date().toISOString(),
  };

  const ingestionResult = await ingestNotificationEvent(envelope);
  if (!ingestionResult.success) {
    throw new Error(ingestionResult.error || "BE-1 notification ingestion failed");
  }

  // 2. Direct EMAIL channel delivery (SMTP dispatch)
  if (channel === "EMAIL" && assignedToEmail) {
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
  }
}

/**
 * Strips worker lease claim metadata from reminder metadata while preserving business fields.
 */
function cleanLeaseMetadata(rawMetadata: any): Prisma.InputJsonObject {
  if (typeof rawMetadata !== "object" || rawMetadata === null || Array.isArray(rawMetadata)) {
    return {};
  }
  const { claim: _removedClaim, ...rest } = rawMetadata as Record<string, any>;
  return rest as Prisma.InputJsonObject;
}

/**
 * Atomically claims a reminder for the current worker process using an updateMany CAS.
 * Sets snoozedUntil to a 2-minute lease window and records claim details in metadata.
 * Returns true if the claim was acquired successfully; returns false if another worker
 * claimed it or if an active user snooze is present.
 */
async function claimReminder(reminder: {
  id: string;
  status: ReminderStatus;
  metadata: any;
}): Promise<boolean> {
  const now = new Date();
  const leaseExpiresAt = new Date(now.getTime() + LEASE_DURATION_MS);

  const cleanMetadata = cleanLeaseMetadata(reminder.metadata);

  // Atomic Compare-And-Swap:
  // Only claim if:
  // 1. Exact ID matches.
  // 2. Status is PENDING or SNOOZED.
  // 3. snoozedUntil is null OR <= now (i.e. not an active lease and not an active user snooze).
  const claimResult = await prisma.reminder.updateMany({
    where: {
      id: reminder.id,
      status: { in: ["PENDING", "SNOOZED"] },
      OR: [
        { snoozedUntil: null },
        { snoozedUntil: { lte: now } },
      ],
    },
    data: {
      snoozedUntil: leaseExpiresAt,
      metadata: {
        ...cleanMetadata,
        claim: {
          workerId: WORKER_ID,
          claimedAt: now.toISOString(),
          leaseExpiresAt: leaseExpiresAt.toISOString(),
          originalStatus: reminder.status,
        },
      },
    },
  });

  return claimResult.count > 0;
}

/**
 * Recovers stale reminder claims from workers that may have crashed or terminated mid-flight.
 * Finds PENDING or SNOOZED reminders with an expired worker claim lease (leaseExpiresAt <= now),
 * clears the worker claim from metadata, and clears snoozedUntil so the reminder can be re-evaluated.
 * Does NOT affect genuine user snoozes (which do not have a worker claim in metadata).
 */
async function recoverStaleReminderClaims(): Promise<number> {
  const now = new Date();

  const leasedReminders = await prisma.reminder.findMany({
    where: {
      status: { in: ["PENDING", "SNOOZED"] },
      snoozedUntil: { not: null, lte: now },
    },
    select: {
      id: true,
      status: true,
      metadata: true,
    },
    take: 50,
  });

  let recoveredCount = 0;

  for (const reminder of leasedReminders) {
    const metadata =
      typeof reminder.metadata === "object" && reminder.metadata !== null
        ? (reminder.metadata as Record<string, any>)
        : null;
    const claim = metadata?.claim;

    if (claim && typeof claim.leaseExpiresAt === "string") {
      const leaseExpiresAt = new Date(claim.leaseExpiresAt);
      if (now >= leaseExpiresAt) {
        const cleanMetadata = cleanLeaseMetadata(metadata);
        const originalStatus = (claim.originalStatus as ReminderStatus) || "PENDING";
        const restoredStatus: ReminderStatus =
          originalStatus === "PENDING" || originalStatus === "SNOOZED" ? originalStatus : "PENDING";

        await prisma.reminder.update({
          where: { id: reminder.id },
          data: {
            status: restoredStatus,
            snoozedUntil: null,
            metadata: cleanMetadata,
          },
        });

        logger.info(
          { reminderId: reminder.id, expiredWorkerId: claim.workerId, leaseExpiresAt: claim.leaseExpiresAt },
          "Recovered stale reminder claim lease"
        );
        recoveredCount++;
      }
    }
  }

  return recoveredCount;
}

/**
 * Handles delivery failures with transient vs permanent classification and exponential backoff.
 * Clears worker claim, sets retry metadata, and schedules backoff via snoozedUntil.
 */
async function handleReminderFailure(
  reminder: { id: string; status: ReminderStatus; metadata: any },
  error: unknown
): Promise<void> {
  const now = new Date();
  const rawMetadata = cleanLeaseMetadata(reminder.metadata);
  const existingRetry = (rawMetadata as any)?.retry || {};
  const currentAttempts = typeof existingRetry.attempts === "number" ? existingRetry.attempts : 0;
  const nextAttempts = currentAttempts + 1;
  const isTransient = isTransientError(error);
  const sanitizedError = (error instanceof Error ? error.message : String(error)).slice(0, 300);

  logger.warn(
    {
      reminderId: reminder.id,
      attempt: nextAttempts,
      isTransient,
      err: sanitizedError,
    },
    "Reminder delivery failed"
  );

  // Permanent failure OR maximum retries reached -> terminal failure
  if (!isTransient || nextAttempts >= MAX_RETRY_ATTEMPTS) {
    const terminalReason = !isTransient ? "PERMANENT_DELIVERY_FAILURE" : "MAX_RETRIES_EXCEEDED";
    await prisma.reminder.update({
      where: { id: reminder.id },
      data: {
        status: "SKIPPED",
        snoozedUntil: null,
        metadata: {
          ...rawMetadata,
          skippedReason: terminalReason,
          retry: {
            attempts: nextAttempts,
            lastAttemptAt: now.toISOString(),
            lastError: sanitizedError,
            terminal: true,
          },
        },
      },
    });
    logger.info(
      { reminderId: reminder.id, terminalReason, attempts: nextAttempts },
      "Reminder marked SKIPPED due to terminal failure"
    );
    return;
  }

  // Transient failure with retries remaining -> schedule exponential backoff
  const delayMs = calculateRetryDelayMs(nextAttempts);
  const nextRetryAt = new Date(now.getTime() + delayMs);

  await prisma.reminder.update({
    where: { id: reminder.id },
    data: {
      status: reminder.status, // preserve PENDING or SNOOZED
      snoozedUntil: nextRetryAt, // retry delay
      metadata: {
        ...rawMetadata,
        retry: {
          attempts: nextAttempts,
          lastAttemptAt: now.toISOString(),
          lastError: sanitizedError,
          nextRetryAt: nextRetryAt.toISOString(),
          terminal: false,
        },
      },
    },
  });

  logger.info(
    { reminderId: reminder.id, attempts: nextAttempts, nextRetryAt: nextRetryAt.toISOString() },
    "Reminder retry scheduled with exponential backoff"
  );
}

/**
 * Re-checks the source entity (e.g. LeadFollowUp or Task) associated with a reminder.
 * Returns true if the reminder is still valid and should proceed to delivery.
 * Returns false if the reminder was completed, skipped, or rescheduled, suppressing current delivery.
 * Throws if a transient database query error occurs so delivery is aborted safely.
 */
async function recheckSourceEntity(reminder: {
  id: string;
  dueAt: Date;
  metadata: any;
}): Promise<boolean> {
  const metadata = cleanLeaseMetadata(reminder.metadata);

  // 1. Lead Follow-Up source re-check
  if (metadata && typeof metadata.leadFollowUpId === "string" && metadata.leadFollowUpId.trim().length > 0) {
    const followUpId = metadata.leadFollowUpId.trim();
    const followUp = await prisma.leadFollowUp.findUnique({
      where: { id: followUpId },
      select: { id: true, status: true, nextFollowUpAt: true },
    });

    // If source follow-up no longer exists, skip reminder
    if (!followUp) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "SKIPPED",
          snoozedUntil: null,
          metadata: {
            ...metadata,
            skippedReason: "SOURCE_DELETED",
            skippedAt: new Date().toISOString(),
          },
        },
      });
      logger.info({ reminderId: reminder.id, followUpId }, "Reminder skipped: source LeadFollowUp no longer exists");
      return false;
    }

    // If source follow-up is already completed, complete reminder
    if (followUp.status === "COMPLETED") {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          snoozedUntil: null,
          metadata: {
            ...metadata,
            completionReason: "SOURCE_COMPLETED",
            completedViaSourceAt: new Date().toISOString(),
          },
        },
      });
      logger.info({ reminderId: reminder.id, followUpId }, "Reminder completed: source LeadFollowUp is already COMPLETED");
      return false;
    }

    // If source follow-up nextFollowUpAt was cleared, skip reminder
    if (!followUp.nextFollowUpAt) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "SKIPPED",
          snoozedUntil: null,
          metadata: {
            ...metadata,
            skippedReason: "SOURCE_DATE_CLEARED",
            skippedAt: new Date().toISOString(),
          },
        },
      });
      logger.info({ reminderId: reminder.id, followUpId }, "Reminder skipped: source LeadFollowUp has no nextFollowUpAt");
      return false;
    }

    // If source follow-up nextFollowUpAt has changed, reschedule reminder dueAt
    const followUpTime = followUp.nextFollowUpAt.getTime();
    const reminderTime = new Date(reminder.dueAt).getTime();
    if (followUpTime !== reminderTime) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          dueAt: followUp.nextFollowUpAt,
          snoozedUntil: null,
          metadata: {
            ...metadata,
            rescheduledFrom: new Date(reminder.dueAt).toISOString(),
            rescheduledTo: followUp.nextFollowUpAt.toISOString(),
            rescheduledAt: new Date().toISOString(),
          },
        },
      });
      logger.info(
        { reminderId: reminder.id, followUpId, previousDueAt: reminder.dueAt, newDueAt: followUp.nextFollowUpAt },
        "Reminder rescheduled: updated dueAt to match source LeadFollowUp nextFollowUpAt"
      );
      return false;
    }

    return true;
  }

  // 2. Task source re-check
  if (metadata && typeof metadata.taskId === "string" && metadata.taskId.trim().length > 0) {
    const taskId = metadata.taskId.trim();
    const task = await prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, status: true, dueDate: true },
    });

    // If source task no longer exists, skip reminder
    if (!task) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "SKIPPED",
          snoozedUntil: null,
          metadata: {
            ...metadata,
            skippedReason: "SOURCE_DELETED",
            skippedAt: new Date().toISOString(),
          },
        },
      });
      logger.info({ reminderId: reminder.id, taskId }, "Reminder skipped: source Task no longer exists");
      return false;
    }

    // If source task is DONE, complete reminder
    if (task.status === "DONE") {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
          snoozedUntil: null,
          metadata: {
            ...metadata,
            completionReason: "SOURCE_COMPLETED",
            completedViaSourceAt: new Date().toISOString(),
          },
        },
      });
      logger.info({ reminderId: reminder.id, taskId }, "Reminder completed: source Task status is DONE");
      return false;
    }

    // If source task dueDate was cleared, skip reminder
    if (!task.dueDate) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "SKIPPED",
          snoozedUntil: null,
          metadata: {
            ...metadata,
            skippedReason: "SOURCE_DATE_CLEARED",
            skippedAt: new Date().toISOString(),
          },
        },
      });
      logger.info({ reminderId: reminder.id, taskId }, "Reminder skipped: source Task has no dueDate");
      return false;
    }

    // If source task dueDate has changed, reschedule reminder dueAt
    const taskTime = task.dueDate.getTime();
    const reminderTime = new Date(reminder.dueAt).getTime();
    if (taskTime !== reminderTime) {
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          dueAt: task.dueDate,
          snoozedUntil: null,
          metadata: {
            ...metadata,
            rescheduledFrom: new Date(reminder.dueAt).toISOString(),
            rescheduledTo: task.dueDate.toISOString(),
            rescheduledAt: new Date().toISOString(),
          },
        },
      });
      logger.info(
        { reminderId: reminder.id, taskId, previousDueAt: reminder.dueAt, newDueAt: task.dueDate },
        "Reminder rescheduled: updated dueAt to match source Task dueDate"
      );
      return false;
    }

    return true;
  }

  // 3. Unknown or manually-created reminder with no recognized source metadata: proceed as normal
  return true;
}

/**
 * Processes a single reminder:
 * - Marks overdue reminders that should fire
 * - Sends notifications through appropriate channels
 * - Creates recurring reminder if configured
 * - Escalates if reminder is missed/overdue beyond threshold
 */
async function processReminder(candidate: {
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

  // 1. Initial filter
  if (candidate.status !== "PENDING" && candidate.status !== "SNOOZED") {
    return;
  }
  if (now < candidate.dueAt) {
    return;
  }
  // Skip if snoozed or active lease in future
  if (candidate.snoozedUntil && candidate.snoozedUntil > now) {
    return;
  }

  // 2. Atomic claim via updateMany CAS
  const claimed = await claimReminder(candidate);
  if (!claimed) {
    return;
  }

  // 3. Re-read live reminder state AFTER acquiring claim
  const reminder = await prisma.reminder.findUnique({
    where: { id: candidate.id },
  });
  if (!reminder || (reminder.status !== "PENDING" && reminder.status !== "SNOOZED")) {
    return;
  }

  // 4. Phase 3A: Re-check source entity state before dispatching to suppress stale notifications
  const shouldProceed = await recheckSourceEntity(reminder);
  if (!shouldProceed) {
    return;
  }

  const targetUserId = reminder.assignedToId || reminder.createdById;

  // Derive stage for metadata
  const isOverdue = now.getTime() - new Date(reminder.dueAt).getTime() > 24 * 60 * 60 * 1000;
  const stage = isOverdue ? "OVERDUE" : "DUE";

  // Fetch user for channel dispatch (email)
  const user = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { email: true },
  });

  try {
    // Fire the notification through BE-1 and channel dispatch
    await dispatchNotification(
      reminder.organizationId,
      targetUserId,
      reminder.id,
      reminder.title,
      reminder.message || "Your reminder is due.",
      reminder.channel,
      user?.email,
      stage,
    );

    const cleanMetadata = cleanLeaseMetadata(reminder.metadata);
    const successMetadata: Prisma.InputJsonObject = {
      ...cleanMetadata,
      stage,
    };

    // Handle recurring reminders
    if (reminder.recurrence !== "NONE") {
      const nextDueAt = calculateNextDueDate(reminder.dueAt, reminder.recurrence);

      if (nextDueAt) {
        // Complete current reminder, clearing lease
        await prisma.reminder.update({
          where: { id: reminder.id },
          data: {
            status: "COMPLETED",
            completedAt: now,
            snoozedUntil: null,
            metadata: successMetadata,
          },
        });

        // Create next recurrence clean of lease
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
              ...successMetadata,
              parentReminderId: reminder.id,
              source: "RECURRING",
              stage: "UPCOMING",
            },
          },
        });
      } else {
        // No next date — complete it, clearing lease
        await prisma.reminder.update({
          where: { id: reminder.id },
          data: {
            status: "COMPLETED",
            completedAt: now,
            snoozedUntil: null,
            metadata: successMetadata,
          },
        });
      }
    } else {
      // Non-recurring: mark as completed after firing, clearing lease
      await prisma.reminder.update({
        where: { id: reminder.id },
        data: {
          status: "COMPLETED",
          completedAt: now,
          snoozedUntil: null,
          metadata: successMetadata,
        },
      });
    }
  } catch (deliveryErr) {
    await handleReminderFailure(reminder, deliveryErr);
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

  // Phase 1: Detect newly overdue follow-ups (PENDING/SCHEDULED -> MISSED or ESCALATED)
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
    const isOverdueBy24h = !!(followUp.nextFollowUpAt && followUp.nextFollowUpAt <= twentyFourHoursAgo);
    const newStatus: FollowUpStatus = isOverdueBy24h ? "ESCALATED" : "MISSED";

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

    const overdueMs = followUp.nextFollowUpAt ? now.getTime() - followUp.nextFollowUpAt.getTime() : 0;
    const hoursOverdue = Math.max(0, Math.round((overdueMs / (1000 * 60 * 60)) * 10) / 10);

    if (!isOverdueBy24h) {
      // Publish follow_up.overdue domain event strictly AFTER status update to MISSED succeeds
      try {
        await DomainEventService.publish({
          eventType: "follow_up.overdue",
          entityType: "FOLLOW_UP",
          organizationId: followUp.organizationId,
          entityId: followUp.id,
          leadId: followUp.leadId,
          title: followUp.title,
          summary: followUp.summary,
          callNotes: followUp.callNotes,
          meetingNotes: followUp.meetingNotes,
          priority: followUp.priority,
          status: "MISSED",
          previousStatus: followUp.status,
          nextFollowUpAt: followUp.nextFollowUpAt ? followUp.nextFollowUpAt.toISOString() : null,
          assignedToId: followUp.assignedToId,
          createdById: followUp.createdById,
          hoursOverdue,
        });
      } catch (eventErr) {
        logger.error(
          { err: eventErr, followUpId: followUp.id, organizationId: followUp.organizationId },
          "Failed to publish follow_up.overdue domain event"
        );
      }

      // Notify the assigned user with stable dedupKey
      if (followUp.assignedToId) {
        const dedupKey = computeStableDedupKey(
          followUp.organizationId,
          followUp.assignedToId,
          `followup_missed_${followUp.id}`
        );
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
          dedupKey,
          metadata: {
            leadFollowUpId: followUp.id,
            source: "FOLLOW_UP_ESCALATION",
          },
        });
      }
    } else {
      // Overdue by 24h+ on initial detection: escalate immediately
      await handleFollowUpEscalationSideEffects(followUp, hoursOverdue);
    }
  }

  // Phase 2: Detect previously MISSED follow-ups that have now crossed the 24h threshold (MISSED -> ESCALATED)
  const missedToEscalate = await prisma.leadFollowUp.findMany({
    where: {
      nextFollowUpAt: { lte: twentyFourHoursAgo },
      status: "MISSED",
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

  for (const followUp of missedToEscalate) {
    await prisma.leadFollowUp.update({
      where: { id: followUp.id },
      data: {
        status: "ESCALATED",
        metadata: {
          ...(typeof followUp.metadata === "object" && followUp.metadata !== null
            ? followUp.metadata
            : {}),
          escalatedAt: now.toISOString(),
          reason: "Overdue by more than 24 hours",
        },
      },
    });

    const overdueMs = followUp.nextFollowUpAt ? now.getTime() - followUp.nextFollowUpAt.getTime() : 0;
    const hoursOverdue = Math.max(0, Math.round((overdueMs / (1000 * 60 * 60)) * 10) / 10);

    await handleFollowUpEscalationSideEffects(followUp, hoursOverdue);
  }
}

/**
 * Dispatches domain events, admin notifications, and escalation email for an escalated follow-up.
 */
async function handleFollowUpEscalationSideEffects(
  followUp: {
    id: string;
    organizationId: string;
    leadId: string;
    title: string | null;
    summary: string | null;
    callNotes: string | null;
    meetingNotes: string | null;
    priority: "LOW" | "MEDIUM" | "HIGH";
    status: string;
    nextFollowUpAt: Date | null;
    assignedToId: string | null;
    createdById: string;
    lead: { name: string; organizationId: string; assignedToId: string | null } | null;
    assignedTo: { email: string; name: string } | null;
  },
  hoursOverdue: number,
): Promise<void> {
  // Publish follow_up.escalated domain event strictly AFTER status update to ESCALATED succeeds
  try {
    await DomainEventService.publish({
      eventType: "follow_up.escalated",
      entityType: "FOLLOW_UP",
      organizationId: followUp.organizationId,
      entityId: followUp.id,
      leadId: followUp.leadId,
      title: followUp.title,
      summary: followUp.summary,
      callNotes: followUp.callNotes,
      meetingNotes: followUp.meetingNotes,
      priority: followUp.priority,
      status: "ESCALATED",
      previousStatus: "MISSED",
      nextFollowUpAt: followUp.nextFollowUpAt ? followUp.nextFollowUpAt.toISOString() : null,
      assignedToId: followUp.assignedToId,
      createdById: followUp.createdById,
      hoursOverdue,
    });
  } catch (eventErr) {
    logger.error(
      { err: eventErr, followUpId: followUp.id, organizationId: followUp.organizationId },
      "Failed to publish follow_up.escalated domain event"
    );
  }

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
      const dedupKey = computeStableDedupKey(
        followUp.organizationId,
        admin.id,
        `followup_escalated_${followUp.id}_${admin.id}`
      );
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
        dedupKey,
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

/**
 * Main engine tick - runs on cron schedule
 * 1. Processes all due reminders
 * 2. Checks for follow-up escalations
 */
export async function runReminderEngine(): Promise<void> {
  logger.info("Reminder engine tick started");

  try {
    // Step 1: Recover any stale worker claim leases from crashed processes
    try {
      const recovered = await recoverStaleReminderClaims();
      if (recovered > 0) {
        logger.info({ recovered }, "Stale reminder claim leases recovered");
      }
    } catch (recoverErr) {
      logger.error({ err: recoverErr }, "Failed to recover stale reminder claims");
    }

    // Step 2: Select bounded candidate batch of due reminders
    const now = new Date();
    const dueReminders =
      (await prisma.reminder.findMany({
        where: {
          status: { in: ["PENDING", "SNOOZED"] },
          dueAt: { lte: now },
          OR: [
            { snoozedUntil: null },
            { snoozedUntil: { lte: now } },
          ],
        },
        orderBy: { dueAt: "asc" },
        take: CANDIDATE_BATCH_LIMIT,
      })) || [];

    logger.info({ count: dueReminders.length }, "Processing due reminders batch");

    for (const reminder of dueReminders) {
      try {
        await processReminder(reminder);
      } catch (err) {
        logger.error({ err, reminderId: reminder.id }, "Failed to process reminder");
      }
    }

    // Step 3: Process follow-up escalations
    await processFollowUpEscalation();

    logger.info("Reminder engine tick completed");
  } catch (err) {
    logger.error({ err }, "Reminder engine tick failed");
  }
}

