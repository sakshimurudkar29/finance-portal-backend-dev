import crypto from "crypto";
import { razorpay } from "../../lib/razorpay";
import { prisma } from "../../lib/prisma";
import { PaymentEventSource, PaymentStatus } from "@prisma/client";
import { recordPaymentEvent } from "./paymentAudit.service";

export class IdempotencyConflictError extends Error {
  constructor() {
    super("Idempotency key was already used for a different payment request.");
    this.name = "IdempotencyConflictError";
  }
}




export async function createOrder(
  amount: number,
  invoiceId: string,
  idempotencyKey?: string
) {
  if (idempotencyKey) {
    const idempotentPayment = await prisma.payment.findUnique({
      where: { idempotencyKey },
    });

    if (idempotentPayment) {
      if (idempotentPayment.invoiceId !== invoiceId || idempotentPayment.amount !== amount) {
        throw new IdempotencyConflictError();
      }

      return {
        paymentId: idempotentPayment.id,
        orderId: idempotentPayment.razorpayOrderId,
        amount: idempotentPayment.amount,
        currency: idempotentPayment.currency,
        status: idempotentPayment.status,
        resumed: true,
      };
    }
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
  return {
    paymentId: existingPayment.id,
    orderId: existingPayment.razorpayOrderId,
    amount: existingPayment.amount,
    currency: existingPayment.currency,
    status: existingPayment.status,
    resumed: true,
  };
}


  const order = await razorpay.orders.create({
    amount: Math.round(amount * 100),
    currency: "INR",
    receipt: `invoice_${invoiceId}`,
    notes: {
      invoiceId,
    },
  });

  const payment = await prisma.payment.create({
    data: {
      invoiceId,
      razorpayOrderId: order.id,
      amount: Number(order.amount) / 100,
      currency: order.currency,
      idempotencyKey,
      status: PaymentStatus.CREATED,
    },
  });

  await recordPaymentEvent({
    paymentId: payment.id,
    status: PaymentStatus.CREATED,
    source: PaymentEventSource.API,
    message: "Razorpay order created",
  });

  return {
    paymentId: payment.id,
    orderId: order.id,
    amount: Number(order.amount) / 100,
    currency: order.currency,
    receipt: order.receipt,
    status: order.status,
    createdAt: new Date(),
  };
}


export function verifyPayment(
  orderId: string,
  paymentId: string,
  signature: string
) {
  const generatedSignature = crypto
    .createHmac("sha256", process.env.KEY_SECRET!)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  const expectedSignature = Buffer.from(generatedSignature, "utf8");
  const receivedSignature = Buffer.from(signature, "utf8");
  const verified =
    expectedSignature.length === receivedSignature.length &&
    crypto.timingSafeEqual(expectedSignature, receivedSignature);

  return {
    verified,
    orderId,
    paymentId,
    signature,
    status: verified ? "PAID" : "FAILED",
    verifiedAt: new Date().toISOString(),
  };
}

export async function getPaymentStatus(
  razorpayOrderId: string
) {
  const order = await razorpay.orders.fetch(razorpayOrderId);

  return {
    orderId: order.id,
    status: order.status,
    amount: Number(order.amount) / 100,
    currency: order.currency,
    createdAt: order.created_at,
  };
}
