import { Router } from "express";
import {
  createMockOrder,
  verifyMockPayment,
} from "../services/payment/paymentService";
import { prisma } from "../lib/prisma";

export const paymentRouter = Router();


/**
 * @openapi
 * /payments/create-order:
 *   post:
 *     tags:
 *       - Payments
 *     summary: Create a mock Razorpay order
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

  const order = createMockOrder(invoiceId, amount);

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
 *     summary: Verify mock payment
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
 *             invoiceId:
 *              type: string
 *               orderId:
 *                 type: string
 *               paymentId:
 *                 type: string
 *               signature:
 *                 type: string
 *     responses:
 *       200:
 *         description: Payment verified successfully
 */
paymentRouter.post("/verify", async (req, res) => {
  const { invoiceId, orderId, paymentId, signature } = req.body;

  if (!invoiceId || !orderId || !paymentId || !signature) {
    return res.status(400).json({
      success: false,
      message: "invoiceId, orderId, paymentId and signature are required",
    });
  }

  const payment = verifyMockPayment(
    orderId,
    paymentId,
    signature
  );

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
 *     summary: Handle mock Razorpay webhook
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
    const { event, invoiceId } = req.body;

    if (!event || !invoiceId) {
      return res.status(400).json({
        success: false,
        message: "event and invoiceId are required",
      });
    }

    if (event === "payment.captured") {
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
      message: "Webhook processed successfully",
      event,
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: "Webhook processing failed",
    });
  }
});