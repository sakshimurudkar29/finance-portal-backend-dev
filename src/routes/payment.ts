import { Router } from "express";
import crypto from "crypto";
import {
  createOrder,
  verifyPayment,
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
 *               orderId:
 *                 type: string
 *               paymentId:
 *                 type: string
 *               signature:
 *                 type: string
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
 */
paymentRouter.post("/verify", async (req, res) => {
  const { invoiceId, orderId, paymentId, signature } = req.body;

  if (!invoiceId || !orderId || !paymentId || !signature) {
    return res.status(400).json({
      success: false,
      message: "invoiceId, orderId, paymentId and signature are required",
    });
  }

  const payment = verifyPayment(
  orderId,
  paymentId,
  signature
);

if (!payment.verified) {
  return res.status(400).json({
    success: false,
    message: "Payment verification failed.",
  });
}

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
  data: payment,
});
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
    
    const payload=JSON.parse(body.toString());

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

    const invoiceId =
          payload.payload.payment.entity.notes.invoiceId;

    if (event === "payment.captured" && invoiceId) {
  await prisma.invoice.update({
    where: {
      id: invoiceId,
    },
    data: {
      status: "PAID",
    },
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