import { PaymentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { config } from "../../shared/config";
import { logger } from "../../shared/logger";
import { reconcileOutstandingPayments } from "./paymentReconciliation.service";
import { changePaymentStatus } from "./paymentState.service";
import { PaymentEventSource } from "@prisma/client";

export const paymentRecoveryMetrics = { lastRun: null as string | null, expiredProcessed: 0, reconciled: 0, stuck: 0, failed: 0 };

export async function runPaymentRecoveryJob() {
  if (!config.payments.recoveryEnabled) {
    logger.info("Payment recovery job skipped by feature flag");
    return { expired: 0, reconciled: 0, stuck: 0 };
  }
  const now = Date.now();
  const staleCreated = await prisma.payment.findMany({ where: { status: PaymentStatus.CREATED, createdAt: { lt: new Date(now - config.payments.expiryMs) } }, select: { id: true } });
  for (const payment of staleCreated) {
    await changePaymentStatus({ paymentId: payment.id, newStatus: PaymentStatus.EXPIRED, source: PaymentEventSource.EXPIRY, message: "Payment session expired during scheduled recovery" });
  }
  const reconciled = config.payments.reconciliationEnabled ? await reconcileOutstandingPayments() : 0;
  const stuck = await prisma.payment.count({ where: { status: PaymentStatus.PENDING, updatedAt: { lt: new Date(now - config.payments.pendingAlertMinutes * 60_000) } } });
  if (stuck) logger.warn({ stuck }, "Payments are stuck in PENDING state");
  Object.assign(paymentRecoveryMetrics, { lastRun: new Date().toISOString(), expiredProcessed: staleCreated.length, reconciled, stuck, failed: 0 });
  logger.info({ expired: staleCreated.length, reconciled, stuck }, "Payment recovery job completed");
  return { expired: staleCreated.length, reconciled, stuck };
}
