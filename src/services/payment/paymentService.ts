import crypto from "crypto";
import { razorpay } from "../../lib/razorpay";

export async function createOrder(
  amount: number,
  invoiceId: string
) {
  const order = await razorpay.orders.create({
    amount: Math.round(amount * 100),
    currency: "INR",
    receipt: `invoice_${invoiceId}`,
    notes: {
      invoiceId,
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