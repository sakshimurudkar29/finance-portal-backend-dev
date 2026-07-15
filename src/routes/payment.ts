import { Router } from "express";
import crypto from "crypto";
import {
  createOrder,
  verifyPayment,
  getPaymentStatus,
} from "../services/payment/paymentService";
import { prisma } from "../lib/prisma";

export const paymentRouter = Router();

/**
 * @openapi
 * /payments/create-order:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Create a Razorpay order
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
 *               - amount
 *             properties:
 *               invoiceId:
 *                 type: string
 *               amount:
 *                 type: number
 *     responses:
 *       200:
 *         description: Mock order created successfully
 */
paymentRouter.post("/create-order", async (req, res) => {
  const { invoiceId, amount } = req.body;

  if (!invoiceId || !amount) {
    return res.status(400).json({
      success: false,
      message: "invoiceId and amount are required",
    });
  }

  const invoice = await prisma.invoice.findUnique({
    where: {
      id: invoiceId,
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

  const existingPayment = await prisma.payment.findFirst({
  where: {
    invoiceId,
    status: {
      in: ["CREATED", "PENDING"],
    },
  },
});

if (existingPayment) {
  return res.json({
    success: true,
    message: "Existing payment order found.",
    data: {
      orderId: existingPayment.razorpayOrderId,
      amount: existingPayment.amount,
      currency: existingPayment.currency,
      paymentId: existingPayment.id,
    },
  });
}

const order = await createOrder(amount, invoiceId);

  return res.json({
    success: true,
    data: order,
  });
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
 *                 description: Razorpay order ID returned by `/payments/create-order` (`order_...`).
 *                 example: order_TDkIl6Qb34wEOL
 *               paymentId:
 *                 type: string
 *                 description: Razorpay payment ID (`razorpay_payment_id`, `pay_...`) returned by a successful Razorpay Checkout. This is not the internal database payment ID.
 *                 example: pay_TDkIl6Qb34wEOL
 *               signature:
 *                 type: string
 *                 description: Razorpay Checkout signature (`razorpay_signature`) returned with the payment ID. Do not generate this value manually.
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
 *       500:
 *         description: Unexpected payment verification error
 */
paymentRouter.post("/verify", async (req, res) => {
  try {
    const { invoiceId, orderId, paymentId, signature } = req.body;

    if (!invoiceId || !orderId || !paymentId || !signature) {
      return res.status(400).json({
        success: false,
        message: "invoiceId, orderId, paymentId and signature are required",
      });
    }
     const existingPayment = await prisma.payment.findUnique({
  where: {
    razorpayOrderId: orderId,
  },
});

if (!existingPayment || existingPayment.invoiceId !== invoiceId) {
  return res.status(404).json({
    success: false,
    message: "Payment record not found.",
  });
}

    if (existingPayment.status === "PAID") {
      return res.json({
        success: true,
        message: "Payment already verified.",
        data: existingPayment,
      });
    }

    const payment = verifyPayment(orderId, paymentId, signature);

    if (!payment.verified) {
      return res.status(400).json({
        success: false,
        message: "Payment verification failed.",
      });
    }

    const updatedPayment = await prisma.payment.update({
      where: {
        razorpayOrderId: orderId,
      },
      data: {
        razorpayPaymentId: paymentId,
        signature,
        status: "PAID",
        paidAt: new Date(),
      },
    });

    await prisma.invoice.update({
      where: {
        id: invoiceId,
      },
      data: {
        status: "PAID",
      },
    });

    return res.json({
      success: true,
      message: "Payment verified successfully.",
      invoiceStatus: "PAID",
      data: updatedPayment,
    });
  } catch (error) {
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
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Payment status
 */
paymentRouter.get("/:paymentId/status", async (req, res) => {
  try {
    const { paymentId } = req.params;

    const payment = await prisma.payment.findUnique({
      where: {
        id: paymentId,
      },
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
    console.error(error);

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
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - event
 *               - invoiceId
 *             properties:
 *               event:
 *                 type: string
 *                 example: payment.captured
 *               invoiceId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Webhook processed successfully
 */
paymentRouter.post("/webhook", async (req, res) => {
  try {
    const signature = req.headers["x-razorpay-signature"] as string;

    if (!signature) {
      return res.status(400).json({
        success: false,
        message: "Missing Razorpay signature.",
      });
    }

    const body = req.body;
    const payload = JSON.parse(body.toString());

    const expectedSignature = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(body)
      .digest("hex");

    if (signature !== expectedSignature) {
      return res.status(401).json({
        success: false,
        message: "Invalid webhook signature.",
      });
    }

    const event = payload.event;
    const invoiceId = payload.payload.payment.entity.notes.invoiceId;

    if (event === "payment.captured" && invoiceId) {
      const entity = payload.payload.payment.entity;

      if (!entity || !entity.order_id) {
        return res.status(400).json({
          success: false,
          message: "Invalid payment payload.",
        });
      }

      await prisma.payment.update({
        where: {
          razorpayOrderId: entity.order_id,
        },
        data: {
          razorpayPaymentId: entity.id,
          status: "PAID",
          webhookReceived: true,
          paidAt: new Date(entity.created_at * 1000),
          method:
            entity.method === "card"
              ? "CARD"
              : entity.method === "netbanking"
              ? "NETBANKING"
              : "UNKNOWN",
        },
      });

      await prisma.invoice.update({
        where: {
          id: invoiceId,
        },
        data: {
          status: "PAID",
        },
      });
    }

    if (event === "payment.failed") {
      const entity = payload.payload.payment.entity;

      await prisma.payment.update({
        where: {
          razorpayOrderId: entity.order_id,
        },
        data: {
          razorpayPaymentId: entity.id,
          status: "FAILED",
          webhookReceived: true,
        },
      });

      return res.json({
        success: true,
        message: "Failed payment recorded.",
      });
    }

    return res.json({
      success: true,
      message: "Webhook processed successfully.",
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Webhook processing failed.",
    });
  }
});
