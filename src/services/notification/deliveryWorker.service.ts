import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import { sendEmail } from "../emailService";
import { notificationMetrics } from "./notificationMetrics.service";
import { validateNotificationSourceContext } from "./pipeline/sourceValidation.service";
import { renderEmailForNotification } from "./templates/templateRegistry.service";

export const MAX_DELIVERY_ATTEMPTS = 3;
export const STALE_LEASE_MS = 5 * 60 * 1000; // 5 minutes stale lease threshold
export const BASE_RETRY_DELAY_MS = 1000; // 1 second base backoff
export const MAX_DELIVERY_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours delivery age limit

/**
 * Classifies errors as transient (network, rate limit, server errors) or permanent
 * (bad address, missing user, 550 SMTP, unsupported channel).
 * Reuses conventions established in ReminderEngine.
 */
export function isTransientDeliveryError(error: unknown): boolean {
  if (!error) return false;

  const message = error instanceof Error ? error.message : String(error);
  const code = (error as any)?.code || (error as any)?.name || "";

  // Permanent failure patterns
  const permanentPatterns = [
    /invalid recipient/i,
    /user not found/i,
    /recipient.*rejected/i,
    /invalid email/i,
    /validation error/i,
    /unsupported channel/i,
    /missing recipient email/i,
    /550/i, // SMTP mailbox unavailable
    /551/i, // SMTP user not local
    /552/i, // SMTP storage allocation exceeded
    /553/i, // SMTP mailbox name invalid
    /554/i, // SMTP transaction failed
  ];

  for (const pattern of permanentPatterns) {
    if (pattern.test(message) || pattern.test(code)) {
      return false;
    }
  }

  // Transient failure patterns
  const transientPatterns = [
    /econnreset/i,
    /etimedout/i,
    /econnrefused/i,
    /ehostunreach/i,
    /enotfound/i,
    /timed? ?out/i,
    /network/i,
    /connection closed/i,
    /socket/i,
    /rate limit/i,
    /429/i,
    /500/i,
    /502/i,
    /503/i,
    /504/i,
    /P1001/i, // Prisma database server unreachable
    /P1002/i, // Prisma database timeout
    /P1008/i, // Prisma operations timed out
    /P1017/i, // Prisma connection closed
    /P2034/i, // Prisma write conflict / deadlock
    /smtp/i,
  ];

  for (const pattern of transientPatterns) {
    if (pattern.test(message) || pattern.test(code)) {
      return true;
    }
  }

  return false;
}

/**
 * Calculates exponential backoff with a cap of 60 seconds.
 */
export function calculateRetryDelayMs(attempt: number, baseDelayMs = BASE_RETRY_DELAY_MS): number {
  const exponent = Math.max(0, attempt - 1);
  const backoff = baseDelayMs * Math.pow(2, exponent);
  return Math.min(backoff, 60_000);
}

/**
 * Formats structured retry metadata into the existing error string column.
 * Prefix format: RETRY_SCHEDULED:nextRetryAt=<ISO>;error=<sanitizedError>
 */
export function formatRetryMetadata(nextRetryAt: Date, cleanError: string): string {
  const sanitized = cleanError.replace(/[\r\n]+/g, " ").slice(0, 300);
  return `RETRY_SCHEDULED:nextRetryAt=${nextRetryAt.toISOString()};error=${sanitized}`;
}

/**
 * Parses structured retry metadata from the error string column.
 * Returns nextRetryAt Date and the clean sanitized error text.
 */
export function parseRetryMetadata(errorStr: string | null | undefined): {
  nextRetryAt: Date | null;
  cleanError: string;
} {
  if (!errorStr || typeof errorStr !== "string") {
    return { nextRetryAt: null, cleanError: "" };
  }
  if (!errorStr.startsWith("RETRY_SCHEDULED:")) {
    return { nextRetryAt: null, cleanError: errorStr };
  }
  const match = errorStr.match(/^RETRY_SCHEDULED:nextRetryAt=([^;]+);error=(.*)$/s);
  if (match) {
    const parsedDate = new Date(match[1]);
    if (!isNaN(parsedDate.getTime())) {
      return { nextRetryAt: parsedDate, cleanError: match[2] };
    }
  }
  return { nextRetryAt: null, cleanError: errorStr };
}

/**
 * Recovers NotificationDelivery records stuck in PROCESSING state due to worker crash
 * or unhandled termination. Uses the existing 'error' column (where CLAIMED:<ISO> is recorded)
 * or 'createdAt' fallback to evaluate lease expiration.
 */
export async function recoverStaleDeliveries(staleThresholdMs = STALE_LEASE_MS): Promise<number> {
  const now = Date.now();
  let recoveredCount = 0;

  try {
    const stuckDeliveries = await (prisma as any).notificationDelivery.findMany({
      where: {
        status: "PROCESSING",
      },
      take: 50,
    });

    for (const delivery of stuckDeliveries) {
      let isStale = false;
      if (delivery.error && delivery.error.startsWith("CLAIMED:")) {
        const claimTimeStr = delivery.error.substring("CLAIMED:".length);
        const claimTime = new Date(claimTimeStr).getTime();
        if (!isNaN(claimTime) && now - claimTime > staleThresholdMs) {
          isStale = true;
        }
      } else if (delivery.createdAt) {
        const createTime = new Date(delivery.createdAt).getTime();
        if (!isNaN(createTime) && now - createTime > staleThresholdMs) {
          isStale = true;
        }
      }

      if (isStale) {
        const recovered = await (prisma as any).notificationDelivery.updateMany({
          where: { id: delivery.id, status: "PROCESSING" },
          data: {
            status: "PENDING",
            error: `STALE_RECOVERED: Prior worker lease expired at ${new Date().toISOString()}`,
          },
        });
        if (recovered && recovered.count > 0) {
          recoveredCount += recovered.count;
          logger.info(
            { deliveryId: delivery.id },
            "Recovered stale NotificationDelivery lease"
          );
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "Error recovering stale NotificationDeliveries");
  }

  return recoveredCount;
}

/**
 * Main Delivery Processor Worker
 * Recovers stale leases, claims eligible PENDING records via atomic CAS,
 * dispatches channel senders, and executes exponential backoff / terminal failure transitions.
 */
export async function processNotificationDeliveries(batchSize = 25): Promise<{
  processed: number;
  succeeded: number;
  failed: number;
  retried: number;
}> {
  // Step 1: Recover any stale PROCESSING leases before selecting candidates
  await recoverStaleDeliveries();

  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let retried = 0;

  try {
    // Step 2: Query candidate PENDING records
    const candidates = await (prisma as any).notificationDelivery.findMany({
      where: {
        status: "PENDING",
      },
      orderBy: { createdAt: "asc" },
      take: batchSize * 2,
    });

    for (const candidate of candidates) {
      if (processed >= batchSize) break;

      // Check if candidate is in active retry backoff delay
      const { nextRetryAt } = parseRetryMetadata(candidate.error);
      if (nextRetryAt && nextRetryAt.getTime() > Date.now()) {
        continue; // Still waiting for retry backoff window
      }

      // Step 3: Atomic CAS claim using updateMany
      // Only the worker winning this update may proceed to execute the sender
      const claimResult = await (prisma as any).notificationDelivery.updateMany({
        where: { id: candidate.id, status: "PENDING" },
        data: {
          status: "PROCESSING",
          attempts: { increment: 1 },
          error: `CLAIMED:${new Date().toISOString()}`,
        },
      });

      if (!claimResult || claimResult.count === 0) {
        // Lost race to another concurrent worker
        continue;
      }

      processed++;

      // Step 4: Load target notification and recipient user
      let delivery = await (prisma as any).notificationDelivery.findUnique({
        where: { id: candidate.id },
        include: {
          notification: {
            include: {
              user: true,
            },
          },
        },
      });

      if (!delivery) {
        // Direct candidate fallback if findUnique not implemented by mock
        delivery = candidate;
      }

      let notification = delivery.notification;
      if (!notification && delivery.notificationId) {
        notification = await (prisma as any).notification.findUnique({
          where: { id: delivery.notificationId },
          include: { user: true },
        });
      }

      let user = notification?.user;
      if (!user && notification?.userId) {
        user = await (prisma as any).user.findUnique({
          where: { id: notification.userId },
        });
      }

      const currentAttempts = delivery.attempts || (candidate.attempts ? candidate.attempts + 1 : 1);

      // Guard 1: Stale Delivery Age Cutoff (Unit 4 Part K)
      if (
        delivery.createdAt &&
        Date.now() - new Date(delivery.createdAt).getTime() > MAX_DELIVERY_AGE_MS
      ) {
        await (prisma as any).notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: "FAILED",
            error: "Terminal failure: Delivery record expired before dispatch (older than 24 hours)",
          },
        });
        notificationMetrics.recordDeliveryTerminalFailure();
        failed++;
        continue;
      }

      // Guard 2: Dismissed / Archived Parent Notification Guard (Unit 4 Part H)
      if (Boolean(notification?.dismissedAt) || Boolean(notification?.archivedAt)) {
        const statusReason = notification.dismissedAt ? "dismissed" : "archived";
        await (prisma as any).notificationDelivery.update({
          where: { id: delivery.id },
          data: {
            status: "FAILED",
            error: `Suppressed: Notification was ${statusReason} prior to delivery`,
          },
        });
        notificationMetrics.recordDeliveryPermanentFailure();
        failed++;
        continue;
      }

      // Guard 3: Source Entity Context Re-check before External Send (Unit 4 Part I)
      if (notification?.category && notification?.entityId && delivery.channel === "EMAIL") {
        const sourceRecheck = await validateNotificationSourceContext({
          organizationId: notification.organizationId,
          aggregateType: notification.category,
          aggregateId: notification.entityId,
          eventType: notification.action || "",
        });

        if (!sourceRecheck.isValid) {
          await (prisma as any).notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: "FAILED",
              error: `Suppressed at delivery: ${sourceRecheck.reason || "Source entity is no longer valid"}`,
            },
          });
          notificationMetrics.recordDeliveryPermanentFailure();
          failed++;
          continue;
        }
      }

      // Step 5: Dispatch to channel sender
      try {
        if (delivery.channel === "EMAIL") {
          const recipientEmail = user?.email;
          if (!recipientEmail || !recipientEmail.includes("@")) {
            throw new Error("Permanent failure: missing or invalid recipient email");
          }

          const renderedEmail = renderEmailForNotification(notification);

          await sendEmail({
            to: recipientEmail,
            subject: renderedEmail.subject,
            body: renderedEmail.html,
          });

          await (prisma as any).notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: "SENT",
              sentAt: new Date(),
              error: null,
            },
          });

          notificationMetrics.recordDeliverySuccess("EMAIL");
          succeeded++;
        } else if (delivery.channel === "IN_APP") {
          await (prisma as any).notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: "DELIVERED",
              sentAt: new Date(),
              error: null,
            },
          });
          notificationMetrics.recordDeliverySuccess("IN_APP");
          succeeded++;
        } else if (delivery.channel === "PUSH") {
          throw new Error("Unsupported channel: PUSH (no provider configured)");
        } else if (delivery.channel === "WHATSAPP") {
          throw new Error("Unsupported channel: WHATSAPP (no notification text sender configured)");
        } else {
          throw new Error(`Unsupported channel: ${delivery.channel}`);
        }
      } catch (err: any) {
        const isTransient = isTransientDeliveryError(err);
        const rawErrMsg = err instanceof Error ? err.message : String(err);
        const sanitizedError = rawErrMsg.slice(0, 300);

        if (!isTransient) {
          // Permanent failure -> mark FAILED immediately with no retry
          await (prisma as any).notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: "FAILED",
              error: sanitizedError,
            },
          });
          notificationMetrics.recordDeliveryPermanentFailure();
          failed++;
          logger.warn(
            { deliveryId: delivery.id, channel: delivery.channel, err: sanitizedError },
            "NotificationDelivery permanent failure"
          );
        } else if (currentAttempts >= MAX_DELIVERY_ATTEMPTS) {
          // Max retries exceeded -> mark FAILED as terminal
          const terminalError = `Terminal failure: MAX_RETRIES_EXCEEDED (${currentAttempts}/${MAX_DELIVERY_ATTEMPTS}) - ${sanitizedError}`;
          await (prisma as any).notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: "FAILED",
              error: terminalError,
            },
          });
          notificationMetrics.recordDeliveryTerminalFailure();
          failed++;
          logger.warn(
            { deliveryId: delivery.id, channel: delivery.channel, attempts: currentAttempts, err: terminalError },
            "NotificationDelivery terminal failure: max retries exceeded"
          );
        } else {
          // Transient failure -> schedule retry with exponential backoff
          const delayMs = calculateRetryDelayMs(currentAttempts);
          const nextRetryAt = new Date(Date.now() + delayMs);
          const retryMetadata = formatRetryMetadata(nextRetryAt, sanitizedError);

          await (prisma as any).notificationDelivery.update({
            where: { id: delivery.id },
            data: {
              status: "PENDING",
              error: retryMetadata,
            },
          });
          notificationMetrics.recordDeliveryTransientRetry();
          retried++;
          logger.info(
            { deliveryId: delivery.id, channel: delivery.channel, attempts: currentAttempts, nextRetryAt: nextRetryAt.toISOString() },
            "NotificationDelivery retry scheduled with backoff"
          );
        }
      }
    }
  } catch (err) {
    logger.error({ err }, "Error running processNotificationDeliveries");
  }

  return { processed, succeeded, failed, retried };
}
