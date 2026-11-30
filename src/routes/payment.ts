import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { PaymentEventSource, PaymentMethod, PaymentStatus } from "@prisma/client";
import {
  createOrder,
  IdempotencyConflictError,
  verifyPayment,
  getPaymentStatus,
} from "../services/payment/paymentService";
import { prisma } from "../lib/prisma";
import { reconcilePayment } from "../services/payment/paymentReconciliation.service";
import { requireAuth, requireOrganization, requireRole } from "../middleware/auth";
import { requirePermission } from "../middleware/requirePermission";
import { PERMISSIONS } from "../shared/constants/permissions";
import { recordPaymentEvent } from "../services/payment/paymentAudit.service";
import { changePaymentStatus } from "../services/payment/paymentState.service";
import {
  settlePayment,
  processRefund,
  validatePaymentAmount,
} from "../services/finance/paymentCoordinator.service";
import { AppError } from "../shared/error";
import { razorpay } from "../lib/razorpay";
import { paymentRateLimiter } from "../middleware/paymentRateLimit";
import { config } from "../shared/config";
import { paymentRecoveryMetrics } from "../services/payment/paymentRecovery.service";
import { buildActivity } from "../lib/activityLogger";
import { resolveInvoiceEntity } from "../services/activityHelper.service";
import { FinanceNotificationAdapter } from "../services/notification/adapters/financeNotification.adapter";
import { logger } from "../shared/logger";
import { scrubSensitiveMetadata } from "../shared/utils/metadataScrubber";

export const paymentRouter = Router();

// Granular RBAC middleware with ADMIN/CEO role fallback for 100% backward compatibility
const requirePaymentManage = (req: Request, res: Response, next: NextFunction) => {
  if (req.user?.role === "ADMIN" || req.user?.role === "CEO") {
    return next();
  }
  return requirePermission(PERMISSIONS.INVOICES_UPDATE)(req, res, next);
};

const requirePaymentView = (req: Request, res: Response, next: NextFunction) => {
  if (req.user?.role === "ADMIN" || req.user?.role === "CEO") {
    return next();
  }
  return requirePermission(PERMISSIONS.INVOICES_VIEW)(req, res, next);
};

const PAYMENT_EXPIRY_MS = config.payments.expiryMs;

async function logPaymentActivity(
  invoiceId: string,
  organizationId: string,
  type: string,
  message: string,
  metadata: Record<string, any> = {}
) {
  try {
    const entity = await resolveInvoiceEntity(invoiceId, organizationId);
    if (entity) {
      await prisma.activity.create({
        data: buildActivity({
          organizationId,
          entityType: entity.entityType,
          entityId: entity.entityId,
          type,
          message,
          userId: undefined,
          metadata: { ...metadata, invoiceId },
        }),
      });
    }
  } catch (e) {
    logger.warn({ err: e }, "Failed to log payment activity");
  }
}

/**
 * @openapi
 * /payments/health:
 *   get:
 *     tags: [Payments]
 *     summary: Check payment subsystem health
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Payment subsystem health
 *       401:
 *         description: Missing, invalid, or expired access token
 *       403:
 *         description: Admin or CEO role with an organization is required
 */
paymentRouter.get("/health", requireAuth, requireOrganization, requireRole(["ADMIN", "CEO"]), async (_req, res) => {
  const webhookConfigured = Boolean(process.env.RAZORPAY_WEBHOOK_SECRET);
  const credentialsConfigured = Boolean(process.env.KEY_ID && process.env.KEY_SECRET);
  try {
    await prisma.$queryRaw`SELECT 1`;
    if (credentialsConfigured) await razorpay.orders.all({ count: 1 });
    return res.json({ success: true, data: { database: "healthy", razorpay: credentialsConfigured ? "healthy" : "not_configured", webhookSecret: webhookConfigured, scheduler: { configured: process.env.NODE_ENV !== "test", ...paymentRecoveryMetrics } } });
  } catch (error) {
    return res.status(503).json({ success: false, data: { database: "healthy", razorpay: "unhealthy", webhookSecret: webhookConfigured, scheduler: process.env.NODE_ENV === "test" ? "disabled" : "scheduled" } });
  }
});

/**
 * @openapi
 * /payments/{paymentId}/history:
 *   get:
 *     tags: [Payments]
 *     summary: Get immutable payment event history
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: paymentId
 *         required: true
 *         description: Internal database payment ID from create-order or verify responses. Do not use a Razorpay payment ID.
 *         schema:
 *           type: string
 *         example: cmrq1ivov002yljgzow5xu3ry
 *     responses:
 *       200:
 *         description: Payment events in chronological order
 */
paymentRouter.get("/:paymentId/history", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  const payment = await prisma.payment.findFirst({ where: { id: req.params.paymentId, invoice: { organizationId: req.user!.organizationId! } }, select: { id: true } });
  if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
  const events = await prisma.paymentEvent.findMany({ where: { paymentId: payment.id }, orderBy: { createdAt: "asc" } });
  return res.json({ success: true, data: events });
});

/**
 * @openapi
 * /payments/create-order:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Create a Razorpay order
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: header
 *         name: Idempotency-Key
 *         required: false
 *         description: A unique client-generated key. Reuse it only when retrying the identical create-order request.
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - invoiceId 
 *               - amount
 *             properties:
 *               invoiceId:
 *                 type: string
 *               amount:
 *                 type: number
 *     responses:
 *       200:
 *         description: Razorpay order created or the existing order resumed
 *       409:
 *         description: The idempotency key was already used for a different request
 */
paymentRouter.post("/create-order", requireAuth, requireOrganization, requirePaymentManage, paymentRateLimiter, async (req, res) => {
  const { invoiceId, amount } = req.body;
  const headerIdempotencyKey = req.get("Idempotency-Key")?.trim();
  const bodyIdempotencyKey = typeof req.body.idempotencyKey === "string" ? req.body.idempotencyKey.trim() : undefined;

  if (!invoiceId || typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({
      success: false,
      message: "invoiceId and amount are required",
    });
  }

  if (headerIdempotencyKey && bodyIdempotencyKey && headerIdempotencyKey !== bodyIdempotencyKey) {
    return res.status(400).json({ success: false, message: "Idempotency-Key header and body value must match." });
  }
  const idempotencyKey = headerIdempotencyKey || bodyIdempotencyKey;

  const invoice = await prisma.invoice.findFirst({
    where: {
      id: invoiceId,
      organizationId: req.user!.organizationId!,
    },
    include: {
      payments: {
        where: { status: "PAID" },
      },
    },
  });

  if (!invoice) {
    return res.status(404).json({
      success: false,
      message: "Invoice not found.",
    });
  }

  if (invoice.status === "PAID") {
    return res.status(400).json({
      success: false,
      message: "Invoice has already been paid.",
    });
  }

  // Overpayment Guard: Enforce amount <= balanceDue
  if (invoice.totalAmount !== null && invoice.totalAmount !== undefined) {
    const existingPaid = (invoice.payments || []).reduce((sum, p) => sum + p.amount, 0);
    const effectiveBalance = Math.max(0, Number(invoice.totalAmount) - existingPaid);
    if (effectiveBalance <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invoice has already been paid in full or has zero balance due.",
      });
    }
    if (amount > effectiveBalance) {
      return res.status(400).json({
        success: false,
        message: `Requested payment amount (${amount}) exceeds outstanding balance of ${effectiveBalance.toFixed(2)}. Overpayment is not permitted.`,
      });
    }
  }

  try {
    const order = await createOrder(amount, invoiceId, idempotencyKey);
    return res.json({ success: true, data: order });
  } catch (error) {
    if (error instanceof IdempotencyConflictError) {
      return res.status(409).json({ success: false, message: error.message });
    }
    logger.error({ requestId: res.locals?.requestId, err: error }, "Failed to create payment order.");
    return res.status(500).json({ success: false, message: "Unable to create payment order." });
  }
});

/**
 * @openapi
 * /payments/verify:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Verify Razorpay payment
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - invoiceId
 *               - orderId
 *               - paymentId
 *               - signature
 *             properties:
 *               invoiceId:
 *                 type: string
 *                 description: Internal invoice ID.
 *                 example: cmr67nn1k000pa3nq0lm879cz
 *               orderId:
 *                 type: string
 *                 description: Razorpay order ID returned by the create-order endpoint.
 *                 example: order_TDkIl6Qb34wEOL
 *               paymentId:
 *                 type: string
 *                 description: Razorpay payment ID returned by a successful Razorpay Checkout. This is not the internal database payment ID.
 *                 example: pay_TDkIl6Qb34wEOL
 *               signature:
 *                 type: string
 *                 description: Razorpay Checkout signature returned with the payment ID. Do not generate this value manually.
 *                 example: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
 *     responses:
 *       200:
 *         description: Payment verified successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 message:
 *                   type: string
 *                 invoiceStatus:
 *                   type: string
 *                 data:
 *                   type: object
 *       400:
 *         description: Missing request fields or an invalid Razorpay signature
 *       404:
 *         description: No payment record exists for the supplied invoice ID and Razorpay order ID
 *       409:
 *         description: Payment was already verified with a different Razorpay payment ID
 *       500:
 *         description: Unexpected payment verification error
 */
paymentRouter.post("/verify", requireAuth, requireOrganization, requirePaymentManage, async (req, res) => {
  try {
    const { invoiceId, orderId, paymentId, signature } = req.body;

    if (!invoiceId || !orderId || !paymentId || !signature) {
      return res.status(400).json({
        success: false,
        message: "invoiceId, orderId, paymentId and signature are required",
      });
    }
    const existingPayment = await prisma.payment.findFirst({
      where: { razorpayOrderId: orderId, invoice: { organizationId: req.user!.organizationId! } },
    });

    if (!existingPayment || existingPayment.invoiceId !== invoiceId) {
      return res.status(404).json({
        success: false,
        message: "Payment record not found.",
      });
    }

    const payment = verifyPayment(orderId, paymentId, signature);

    if (!payment.verified) {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed.",
      });
    }

    if (existingPayment.status === "PAID") {
      if (existingPayment.razorpayPaymentId && existingPayment.razorpayPaymentId !== paymentId) {
        return res.status(409).json({ success: false, message: "Payment was already verified with a different Razorpay payment ID." });
      }
      return res.json({
        success: true,
        message: "Payment already verified.",
        data: existingPayment,
      });
    }

    const settlement = await settlePayment({
      paymentId: existingPayment.id,
      organizationId: req.user!.organizationId!,
      razorpayPaymentId: paymentId,
      signature,
      paidAt: new Date(),
      source: PaymentEventSource.VERIFY,
      message: "Payment verified successfully",
    });

    // Log timeline activity for payment verification
    await logPaymentActivity(
      invoiceId,
      req.user!.organizationId!,
      "PAYMENT_VERIFIED",
      `Payment of ${settlement.payment.amount} ${settlement.payment.currency} verified successfully`,
      { amount: settlement.payment.amount, currency: settlement.payment.currency, razorpayPaymentId: paymentId }
    );

    // Notify via Finance adapter
    try {
      await FinanceNotificationAdapter.notifyPaymentReceived({
        organizationId: req.user!.organizationId!,
        paymentId: settlement.payment.id,
        invoiceId,
        amount: settlement.payment.amount,
        currency: settlement.payment.currency,
        actorId: req.user?.userId,
      });
    } catch (notifErr: any) {
      logger.error({ err: notifErr?.message, paymentId: settlement.payment.id }, "Failed to dispatch payment received notification");
    }

    return res.json({
      success: true,
      message: settlement.alreadySettled ? "Payment already verified." : "Payment verified successfully.",
      invoiceStatus: settlement.invoiceStatus,
      data: settlement.payment,
    });
  } catch (error: any) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }
    return res.status(500).json({
      success: false,
      message: "Payment verification failed.",
    });
  }
});

/**
 * @openapi
 * /payments/{paymentId}/status:
 *   get:
 *     tags:
 *       - Payments
 *     summary: Get latest payment status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: paymentId
 *         required: true
 *         description: Internal database payment ID from create-order or verify responses. Do not use a Razorpay payment ID.
 *         schema:
 *           type: string
 *         example: cmrq1ivov002yljgzow5xu3ry
 *     responses:
 *       200:
 *         description: Payment status
 */
paymentRouter.get("/:paymentId/status", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  try {
    const { paymentId } = req.params;

    const payment = await prisma.payment.findFirst({
      where: { id: paymentId, invoice: { organizationId: req.user!.organizationId! } },
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found",
      });
    }

    if (
      payment.status === "PAID" ||
      payment.status === "FAILED"
    ) {
      return res.json({
        success: true,
        source: "database",
        data: payment,
      });
    }

    const razorpayStatus =
      await getPaymentStatus(payment.razorpayOrderId);

    return res.json({
      success: true,
      source: "razorpay",
      localStatus: payment.status,
      razorpayStatus,
    });
  } catch (error) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Failed to fetch payment status.");

    return res.status(500).json({
      success: false,
      message: "Failed to fetch payment status",
    });
  }
});

/**
 * @openapi
 * /payments/webhook:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Handle Razorpay webhook
 *     description: Razorpay calls this endpoint directly. Do not invoke it from Swagger UI because the X-Razorpay-Signature must be calculated by Razorpay over the exact raw request body.
 *     parameters:
 *       - in: header
 *         name: X-Razorpay-Signature
 *         required: true
 *         description: HMAC SHA-256 signature generated by Razorpay using the webhook secret and the exact raw request body.
 *         schema:
 *           type: string
 *       - in: header
 *         name: X-Razorpay-Event-Id
 *         required: false
 *         description: Razorpay event ID used for duplicate-delivery protection.
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       description: The complete, unmodified Razorpay webhook event body. The invoice ID is read from payload.payment.entity.notes.invoiceId.
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Webhook processed successfully
 *       400:
 *         description: Missing signature or malformed webhook payload
 *       401:
 *         description: Invalid webhook signature
 *       503:
 *         description: Webhook secret is not configured
 */
paymentRouter.post("/webhook", async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"] as string;
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

    if (!signature) {
      return res.status(400).json({
        success: false,
        message: "Missing Razorpay signature.",
      });
    }

    if (!webhookSecret) {
      return res.status(503).json({ success: false, message: "Razorpay webhook secret is not configured." });
    }

    const body = req.body;
    if (!Buffer.isBuffer(body)) {
      return res.status(400).json({ success: false, message: "Webhook body must be raw JSON." });
    }

    let payload: any;
    try {
      payload = JSON.parse(body.toString("utf8"));
    } catch {
      return res.status(400).json({ success: false, message: "Invalid webhook JSON payload." });
    }

    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(body)
      .digest("hex");

    const expectedSignatureBuffer = Buffer.from(expectedSignature, "utf8");
    const receivedSignatureBuffer = Buffer.from(signature, "utf8");
    if (
      expectedSignatureBuffer.length !== receivedSignatureBuffer.length ||
      !crypto.timingSafeEqual(expectedSignatureBuffer, receivedSignatureBuffer)
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid webhook signature.",
      });
    }

    const event = payload.event;
    const webhookEventId = (req.headers["x-razorpay-event-id"] as string | undefined) ?? crypto.createHash("sha256").update(body).digest("hex");
    try {
      await prisma.paymentWebhookEvent.create({ data: { razorpayEventId: webhookEventId, eventType: event } });
    } catch (error: any) {
      if (error?.code === "P2002") return res.json({ success: true, message: "Webhook already processed." });
      throw error;
    }
    const entity = payload?.payload?.payment?.entity;
    const invoiceId = entity?.notes?.invoiceId;

    if (event === "payment.captured" && invoiceId) {
      if (!entity || !entity.order_id) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment payload.",
        });
      }

      const paymentToSettle = (typeof (prisma.payment as any).findUnique === "function"
        ? await prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id }, include: { invoice: true } })
        : null) || (typeof (prisma.payment as any).findFirst === "function"
        ? await prisma.payment.findFirst({ where: { razorpayOrderId: entity.order_id }, include: { invoice: true } })
        : null);

      if (!paymentToSettle) {
        logger.warn(
          { orderId: entity.order_id, razorpayPaymentId: entity.id, invoiceId },
          "Payment captured webhook received for unregistered order ID. Mutation rejected to preserve financial integrity."
        );
        return res.status(404).json({
          success: false,
          message: "Payment order not found. Cannot mark invoice PAID without verified settlement evidence.",
        });
      }

      // Validate invoice reference consistency
      if (paymentToSettle.invoiceId !== invoiceId) {
        logger.warn(
          {
            orderId: entity.order_id,
            registeredInvoiceId: paymentToSettle.invoiceId,
            webhookInvoiceId: invoiceId,
          },
          "Payment captured webhook invoiceId mismatch with registered payment order."
        );
        return res.status(409).json({
          success: false,
          message: "Payment order is assigned to a different invoice.",
        });
      }

      // Settle payment atomically via Payment Coordinator, recalculating balances and preventing overpayment
      const settlement = await settlePayment({
        paymentId: paymentToSettle.id,
        organizationId: paymentToSettle.invoice?.organizationId,
        razorpayPaymentId: entity.id,
        method: entity.method === "card" ? PaymentMethod.CARD : PaymentMethod.RAZORPAY,
        paidAt: entity.created_at ? new Date(entity.created_at * 1000) : new Date(),
        source: PaymentEventSource.WEBHOOK,
        message: "Payment captured via webhook",
        metadata: scrubSensitiveMetadata({
          razorpayOrderId: entity.order_id,
          razorpayPaymentId: entity.id,
          amountPaise: entity.amount,
        }),
      });

      const updatedPayment = settlement.payment;

      // Log timeline activity for webhook payment capture
      try {
        const capturedInvoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { organizationId: true } });
        if (capturedInvoice) {
          const entityRes = await resolveInvoiceEntity(invoiceId, capturedInvoice.organizationId);
          if (entityRes) {
            await prisma.activity.create({
              data: buildActivity({
                organizationId: capturedInvoice.organizationId,
                entityType: entityRes.entityType,
                entityId: entityRes.entityId,
                type: "PAYMENT_CAPTURED",
                message: "Payment captured via webhook",
                userId: undefined,
                metadata: { razorpayPaymentId: entity.id, invoiceId, event: "payment.captured" },
              }),
            });
          }

          // Notify via Finance adapter (deduplicated against /verify via ${organizationId}:payment_received:${payment.id})
          try {
            await FinanceNotificationAdapter.notifyPaymentReceived({
              organizationId: capturedInvoice.organizationId,
              paymentId: updatedPayment.id,
              invoiceId,
              amount: updatedPayment.amount,
              currency: updatedPayment.currency,
            });
          } catch (notifErr: any) {
            logger.error({ err: notifErr?.message, paymentId: updatedPayment.id }, "Failed to dispatch webhook payment received notification");
          }
        }
      } catch (e) {
        logger.warn({ err: e }, "Failed to log webhook payment capture activity");
      }
    }

    if ((event === "refund.processed" || event === "refund.created") && payload?.payload?.refund?.entity) {
      const refundEntity = payload.payload.refund.entity;
      const rzpPaymentId = refundEntity.payment_id;
      const refundAmountINR = refundEntity.amount ? refundEntity.amount / 100 : undefined;
      const paymentRecord = await prisma.payment.findFirst({
        where: { razorpayPaymentId: rzpPaymentId },
      });
      if (paymentRecord) {
        await processRefund({
          paymentId: paymentRecord.id,
          amount: refundAmountINR,
          reason: refundEntity.notes?.reason || "Refund processed via webhook",
          source: PaymentEventSource.WEBHOOK,
          refundId: refundEntity.id,
          metadata: {
            razorpayRefundId: refundEntity.id,
            webhookEvent: event,
            webhookEventId,
          },
        });
      }
    }

    if (event === "payment.failed") {
      if (!entity?.order_id) {
        return res.status(400).json({ success: false, message: "Invalid payment failure payload." });
      }

      const existingPayment = (typeof (prisma.payment as any).findUnique === "function"
        ? await prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id } })
        : null) || (typeof (prisma.payment as any).findFirst === "function"
        ? await prisma.payment.findFirst({ where: { razorpayOrderId: entity.order_id } })
        : null);

      if (!existingPayment) {
        logger.warn({ orderId: entity.order_id }, "Payment failed webhook received for unknown payment record.");
        return res.status(404).json({ success: false, message: "Payment record not found." });
      }

      const failureReason = entity.error_description || "Payment failed at Razorpay";

      const failedPayment = await prisma.payment.update({
        where: {
          id: existingPayment.id,
        },
        data: {
          razorpayPaymentId: entity.id || existingPayment.razorpayPaymentId,
          status: "FAILED",
          failureReason,
          lastCheckedAt: new Date(),
          webhookReceived: true,
        },
      });

      // Record immutable PaymentEvent in audit history
      await recordPaymentEvent({
        paymentId: failedPayment.id,
        previousStatus: existingPayment.status,
        status: PaymentStatus.FAILED,
        source: PaymentEventSource.WEBHOOK,
        message: failureReason,
        metadata: scrubSensitiveMetadata({
          razorpayPaymentId: entity.id,
          razorpayOrderId: entity.order_id,
          errorCode: entity.error_code,
          errorDescription: entity.error_description,
          errorSource: entity.error_source,
          errorStep: entity.error_step,
          errorReason: entity.error_reason,
        }),
      });

      // Log timeline activity for webhook payment failure
      try {
        const failedInvoice = await prisma.invoice.findUnique({ where: { id: invoiceId }, select: { organizationId: true } });
        if (failedInvoice) {
          const entityRes = await resolveInvoiceEntity(invoiceId, failedInvoice.organizationId);
          if (entityRes) {
            await prisma.activity.create({
              data: buildActivity({
                organizationId: failedInvoice.organizationId,
                entityType: entityRes.entityType,
                entityId: entityRes.entityId,
                type: "PAYMENT_FAILED",
                message: "Payment failed via webhook",
                userId: undefined,
                metadata: { razorpayPaymentId: entity.id, invoiceId, event: "payment.failed" },
              }),
            });
          }

          // Notify via Finance adapter
          try {
            await FinanceNotificationAdapter.notifyPaymentFailed({
              organizationId: failedInvoice.organizationId,
              paymentId: failedPayment.id,
              invoiceId,
              amount: failedPayment.amount,
              currency: failedPayment.currency,
              failureReason: entity.error_description || entity.error_reason || undefined,
            });
          } catch (notifErr: any) {
            logger.error({ err: notifErr?.message, paymentId: failedPayment.id }, "Failed to dispatch webhook payment failed notification");
          }
        }
      } catch (e) {
        logger.warn({ err: e }, "Failed to log webhook payment failure activity");
      }
    }

    await prisma.paymentWebhookEvent.update({
      where: { razorpayEventId: webhookEventId },
      data: { processedAt: new Date() },
    });

    return res.json({
      success: true,
      message: event === "payment.failed" ? "Failed payment recorded." : "Webhook processed successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Webhook processing failed.",
    });
  }
});


/**
 * @openapi
 * /payments/status/{orderId}:
 *   get:
 *     tags:
 *       - Payments
 *     summary: Get payment status
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: orderId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Payment status fetched successfully
 */
paymentRouter.get("/status/:orderId", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  try {
    const payment = await prisma.payment.findFirst({
      where: { razorpayOrderId: req.params.orderId, invoice: { organizationId: req.user!.organizationId! } },
    });

    if (!payment) {
      return res.status(404).json({
        success: false,
        message: "Payment not found",
      });
    }

    const updatedPayment = await prisma.payment.update({
      where: {
        razorpayOrderId: req.params.orderId,
      },
      data: {
        lastCheckedAt: new Date(),
      },
    });

    return res.json({
      success: true,
      data: {
        ...updatedPayment,
        expired: updatedPayment.status === PaymentStatus.EXPIRED,
      },
    });
  } catch (error) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Unable to fetch payment status.");

    return res.status(500).json({
      success: false,
      message: "Unable to fetch payment status",
    });
  }
});

paymentRouter.post(
  "/reconcile/:invoiceId",
  requireAuth,
  requireOrganization,
  requirePaymentManage,
  async (req, res) => {
    try {
      const invoice = await prisma.invoice.findFirst({
        where: {
          id: req.params.invoiceId,
          organizationId: req.user!.organizationId!,
        },
        select: { id: true },
      });

      if (!invoice) {
        return res.status(404).json({ success: false, message: "Invoice not found." });
      }

      const result = await reconcilePayment(
        invoice.id,
        req.user!.organizationId!,
        undefined,
        { confirmGhostReset: Boolean((req.body as any)?.confirmGhostReset) }
      );
      return res.json({ success: true, data: result });
    } catch (error) {
      logger.error({ requestId: res.locals?.requestId, err: error }, "Unable to reconcile payment.");
      return res.status(500).json({ success: false, message: "Unable to reconcile payment." });
    }
  }
);

/**
 * @openapi
 * /payments/analytics:
 *   get:
 *     tags: [Payments]
 *     summary: Get payment operational metrics
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Payment metrics for the current organization
 */
paymentRouter.get(
  "/analytics",
  requireAuth,
  requireOrganization,
  requirePaymentView,
  async (req, res) => {
    try {
      const where = { invoice: { organizationId: req.user!.organizationId! } };
      const [total, successful, failed, expired, retries, methods, paid] = await Promise.all([
        prisma.payment.count({ where }),
        prisma.payment.count({ where: { ...where, status: PaymentStatus.PAID } }),
        prisma.payment.count({ where: { ...where, status: PaymentStatus.FAILED } }),
        prisma.payment.count({ where: { ...where, status: PaymentStatus.EXPIRED } }),
        prisma.payment.aggregate({ where, _sum: { paymentAttempts: true } }),
        prisma.payment.groupBy({ by: ["method"], where, _count: { _all: true } }),
        prisma.payment.findMany({
          where: { ...where, status: PaymentStatus.PAID, paidAt: { not: null } },
          select: { createdAt: true, paidAt: true, paymentAttempts: true },
        }),
      ]);
      const recovered = paid.filter((payment) => payment.paymentAttempts > 1).length;
      const averagePaymentTimeMs = paid.length
        ? paid.reduce((sum, payment) => sum + (payment.paidAt!.getTime() - payment.createdAt.getTime()), 0) / paid.length
        : 0;
      return res.json({
        success: true,
        data: {
          totalPayments: total,
          successfulPayments: successful,
          failedPayments: failed,
          expiredPayments: expired,
          retryCount: Math.max(0, (retries._sum.paymentAttempts ?? 0) - total),
          recoveryRate: successful ? recovered / successful : 0,
          averagePaymentTimeMs,
          successPercentage: total ? (successful / total) * 100 : 0,
          methodBreakdown: Object.fromEntries(methods.map((item) => [item.method, item._count._all])),
        },
      });
    } catch (error) {
      logger.error({ requestId: res.locals?.requestId, err: error }, "Unable to calculate payment analytics.");
      return res.status(500).json({ success: false, message: "Unable to calculate payment analytics." });
    }
  }
);

/**
 * @openapi
 * /payments/retry/{invoiceId}:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Retry payment for an invoice
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: invoiceId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Payment order created successfully
 */
paymentRouter.post("/retry/:invoiceId", requireAuth, requireOrganization, requirePaymentManage, paymentRateLimiter, async (req, res) => {
  try {
    const invoiceWithItems = await prisma.invoice.findFirst({
      where: {
        id: req.params.invoiceId,
        organizationId: req.user!.organizationId!,
      },
      include: {
        items: true,
      },
    });

    if (!invoiceWithItems) {
      return res.status(404).json({
        success: false,
        message: "Invoice not found.",
      });
    }

    if (invoiceWithItems.status === "PAID") {
      return res.status(400).json({
        success: false,
        message: "Invoice already paid.",
      });
    }

    const retryAmount = (invoiceWithItems.balanceDue !== null && invoiceWithItems.balanceDue !== undefined && Number(invoiceWithItems.balanceDue) > 0)
      ? Number(invoiceWithItems.balanceDue)
      : (invoiceWithItems.totalAmount !== null && invoiceWithItems.totalAmount !== undefined && Number(invoiceWithItems.totalAmount) > 0)
        ? Number(invoiceWithItems.totalAmount)
        : invoiceWithItems.items.reduce(
            (sum, item) => sum + Number(item.price) * item.quantity,
            0
          );

    const existingPayment = await prisma.payment.findFirst({
      where: {
        invoiceId: invoiceWithItems.id,
        status: {
          in: ["CREATED", "PENDING"],
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (existingPayment) {
      const isExpired =
        Date.now() - existingPayment.createdAt.getTime() > PAYMENT_EXPIRY_MS;

      if (isExpired) {
        await changePaymentStatus({
          paymentId: existingPayment.id,
          newStatus: PaymentStatus.EXPIRED,
          source: PaymentEventSource.EXPIRY,
          message: "Payment session expired",
          data: { failureReason: "Payment session expired" },
        });
      } else {
        return res.json({
          success: true,
          message: "Existing active payment found.",
          data: {
            orderId: existingPayment.razorpayOrderId,
            amount: existingPayment.amount,
            currency: existingPayment.currency,
            status: existingPayment.status,
          },
        });
      }
    }

    const order = await createOrder(retryAmount, invoiceWithItems.id);
    const retryPayment = await prisma.payment.findUnique({
      where: { razorpayOrderId: order.orderId },
      select: { id: true },
    });
    if (retryPayment) {
      await recordPaymentEvent({ paymentId: retryPayment.id, status: PaymentStatus.CREATED, source: PaymentEventSource.RETRY, message: "Retry requested" });
    }

    // Log timeline activity for payment retry
    await logPaymentActivity(
      invoiceWithItems.id,
      req.user!.organizationId!,
      "PAYMENT_RETRY",
      "Payment retry initiated for invoice",
      { amount: retryAmount }
    );

    return res.json({
      success: true,
      message: "Retry payment order created.",
      data: order,
    });
  } catch (error) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Unable to retry payment.");

    return res.status(500).json({
      success: false,
      message: "Unable to retry payment.",
    });
  }
});

paymentRouter.get("/dashboard", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  try {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(startOfDay); startOfWeek.setDate(startOfWeek.getDate() - startOfWeek.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const where = { invoice: { organizationId: req.user!.organizationId! } };
    const [payments, recent, discrepancyCount] = await Promise.all([
      prisma.payment.findMany({
        where,
        select: {
          id: true,
          amount: true,
          status: true,
          paidAt: true,
          createdAt: true,
          paymentAttempts: true,
          failureReason: true,
          events: {
            select: { metadata: true, status: true },
          },
        },
      }),
      prisma.payment.findMany({ where, orderBy: { createdAt: "desc" }, take: 10, include: { invoice: { select: { id: true, clientName: true } } } }),
      typeof (prisma.invoice as any)?.count === "function"
        ? prisma.invoice.count({
            where: {
              organizationId: req.user!.organizationId!,
              reconciliationStatus: "DISCREPANCY",
            },
          })
        : Promise.resolve(0),
    ]);

    const getNetPaidAmount = (p: any): number => {
      if (p.status === PaymentStatus.REFUNDED) return 0;
      if (p.status !== PaymentStatus.PAID) return 0;
      const originalAmount = Number(p.amount || 0);
      let totalRefunded = 0;
      if (Array.isArray(p.events)) {
        for (const evt of p.events) {
          const meta = evt.metadata as Record<string, any> | null;
          if (meta && meta.refundAmount !== undefined && meta.refundAmount !== null) {
            totalRefunded += Number(meta.refundAmount);
          }
        }
      }
      return Math.max(0, originalAmount - totalRefunded);
    };

    const paid = payments.filter((p) => p.status === PaymentStatus.PAID);
    const revenueSince = (date: Date) =>
      paid
        .filter((p) => p.paidAt && p.paidAt >= date)
        .reduce((sum, p) => sum + getNetPaidAmount(p), 0);
    const failureReasons = new Map<string, number>();
    payments.filter((p) => p.status === PaymentStatus.FAILED).forEach((p) => failureReasons.set(p.failureReason || "Unknown", (failureReasons.get(p.failureReason || "Unknown") || 0) + 1));
    const averageCompletionTime = paid.length ? paid.reduce((sum, p) => sum + (p.paidAt!.getTime() - p.createdAt.getTime()), 0) / paid.length : 0;
    return res.json({ success: true, data: {
      todayRevenue: revenueSince(startOfDay), weekRevenue: revenueSince(startOfWeek), monthRevenue: revenueSince(startOfMonth),
      pendingPayments: payments.filter((p) => p.status === PaymentStatus.PENDING || p.status === PaymentStatus.CREATED).length,
      expiredPayments: payments.filter((p) => p.status === PaymentStatus.EXPIRED).length,
      failedPayments: payments.filter((p) => p.status === PaymentStatus.FAILED).length,
      successfulPayments: paid.length, successRate: payments.length ? (paid.length / payments.length) * 100 : 0,
      recoveryRate: paid.length ? (paid.filter((p) => p.paymentAttempts > 1).length / paid.length) * 100 : 0,
      averageCompletionTime, recentPayments: recent,
      reconciliationDiscrepanciesCount: discrepancyCount,
      topFailedReasons: [...failureReasons.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([reason, count]) => ({ reason, count })),
    }});
  } catch (error) {
    logger.error({ requestId: res.locals.requestId, err: error }, "Unable to build payment dashboard.");
    return res.status(500).json({ success: false, message: "Unable to build payment dashboard." });
  }
});

paymentRouter.get("/export", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  const payments = await prisma.payment.findMany({ where: { invoice: { organizationId: req.user!.organizationId! } }, include: { invoice: { select: { id: true, clientName: true } } }, orderBy: { createdAt: "desc" } });
  const q = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const csv = ["Invoice,Customer,Amount,Status,Method,Paid At,Retry Count,Failure Reason", ...payments.map((p) => [p.invoice.id, p.invoice.clientName, p.amount, p.status, p.method, p.paidAt?.toISOString(), p.paymentAttempts, p.failureReason].map(q).join(","))].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", "attachment; filename=payments.csv"); return res.send(csv);
});

paymentRouter.get("/", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  const { invoiceId, paymentId, status, method, customer, from, to, minAmount, maxAmount, retries } = req.query;
  const where: any = { invoice: { organizationId: req.user!.organizationId!, ...(invoiceId ? { id: String(invoiceId) } : {}), ...(customer ? { clientName: { contains: String(customer), mode: "insensitive" } } : {}) } };
  if (paymentId) where.id = String(paymentId); if (status) where.status = String(status); if (method) where.method = String(method);
  if (from || to) where.createdAt = { ...(from ? { gte: new Date(String(from)) } : {}), ...(to ? { lte: new Date(String(to)) } : {}) };
  if (minAmount || maxAmount) where.amount = { ...(minAmount ? { gte: Number(minAmount) } : {}), ...(maxAmount ? { lte: Number(maxAmount) } : {}) };
  if (retries) where.paymentAttempts = { gte: Number(retries) };
  const payments = await prisma.payment.findMany({ where, include: { invoice: { select: { id: true, clientName: true } } }, orderBy: { createdAt: "desc" }, take: 100 });
  return res.json({ success: true, data: payments });
});

/**
 * @openapi
 * /payments/refund:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Process a payment refund (full or partial)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - paymentId
 *             properties:
 *               paymentId:
 *                 type: string
 *               amount:
 *                 type: number
 *                 description: Refund amount. If omitted, the full payment amount is refunded.
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Refund processed successfully
 *       400:
 *         description: Invalid refund amount or payment not settled
 *       404:
 *         description: Payment not found
 */
paymentRouter.post("/refund", requireAuth, requireOrganization, requirePaymentManage, async (req, res) => {
  try {
    const { paymentId, amount, reason, refundId } = req.body;
    if (!paymentId) {
      return res.status(400).json({ success: false, message: "paymentId is required." });
    }
    if (amount !== undefined && (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0)) {
      return res.status(400).json({ success: false, message: "Refund amount must be a positive number." });
    }

    const result = await processRefund({
      paymentId,
      organizationId: req.user!.organizationId!,
      amount,
      reason,
      source: PaymentEventSource.API,
      refundId: typeof refundId === "string" ? refundId.trim() : undefined,
    });

    return res.json({
      success: true,
      message: result.alreadyProcessed ? "Refund already processed." : "Refund processed successfully.",
      data: result,
    });
  } catch (error: any) {
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({ success: false, message: error.message });
    }
    return res.status(500).json({ success: false, message: "Failed to process refund." });
  }
});

paymentRouter.get("/:id", requireAuth, requireOrganization, requirePaymentView, async (req, res) => {
  const payment = await prisma.payment.findFirst({ where: { id: req.params.id, invoice: { organizationId: req.user!.organizationId! } }, include: { invoice: { include: { items: true } }, events: { orderBy: { createdAt: "asc" } } } });
  if (!payment) return res.status(404).json({ success: false, message: "Payment not found." });
  return res.json({ success: true, data: payment });
});
