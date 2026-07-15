import crypto from "crypto";
import { razorpay } from "../../lib/razorpay";
import { prisma } from "../../lib/prisma";




export async function createOrder(
  amount: number,
  invoiceId: string
) {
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

  await prisma.payment.create({
    data: {
      invoiceId,
      razorpayOrderId: order.id,
      amount: Number(order.amount) / 100,
      currency: order.currency,
      status: "CREATED",
    },
  });

  return {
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
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");

  const verified = generatedSignature === signature;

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