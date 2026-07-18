import { PaymentEventSource, PaymentMethod, PaymentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { razorpay } from "../../lib/razorpay";
import { recordPaymentEvent } from "./paymentAudit.service";

type ReconciliationResult = {
  paymentId: string;
  invoiceId: string;
  status: PaymentStatus;
  razorpayPaymentId: string | null;
  reconciled: boolean;
};

function paymentMethod(method: string | undefined): PaymentMethod {
  return method === "card" ? PaymentMethod.CARD : PaymentMethod.RAZORPAY;
}

export async function reconcilePayment(invoiceId: string): Promise<ReconciliationResult> {
  const payment = await prisma.payment.findFirst({
    where: { invoiceId },
    orderBy: { createdAt: "desc" },
  });

  if (!payment) {
    throw new Error("No payment exists for this invoice.");
  }

  const razorpayPayments = await razorpay.orders.fetchPayments(payment.razorpayOrderId);
  const capturedPayment = razorpayPayments.items.find(
    (item) => item.status === "captured"
  );
  const failedPayment = razorpayPayments.items.find(
    (item) => item.status === "failed"
  );

  if (capturedPayment) {
    const [updatedPayment] = await prisma.$transaction([
      prisma.payment.update({
        where: { id: payment.id },
        data: {
          razorpayPaymentId: capturedPayment.id,
          status: PaymentStatus.PAID,
          method: paymentMethod(capturedPayment.method),
          paidAt: payment.paidAt ?? new Date(),
          failureReason: null,
          lastCheckedAt: new Date(),
        },
      }),
      prisma.invoice.update({
        where: { id: invoiceId },
        data: { status: "PAID" },
      }),
    ]);
    await recordPaymentEvent({ paymentId: updatedPayment.id, previousStatus: payment.status, status: PaymentStatus.PAID, source: PaymentEventSource.RECONCILIATION, message: "Payment reconciled from Razorpay", metadata: { razorpayPaymentId: capturedPayment.id } });

    return {
      paymentId: updatedPayment.id,
      invoiceId,
      status: updatedPayment.status,
      razorpayPaymentId: updatedPayment.razorpayPaymentId,
      reconciled: true,
    };
  }

  if (failedPayment) {
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        razorpayPaymentId: failedPayment.id,
        status: PaymentStatus.FAILED,
        failureReason: failedPayment.error_description || "Payment failed at Razorpay",
        lastCheckedAt: new Date(),
      },
    });
    await recordPaymentEvent({ paymentId: updatedPayment.id, previousStatus: payment.status, status: PaymentStatus.FAILED, source: PaymentEventSource.RECONCILIATION, message: "Payment failure reconciled from Razorpay", metadata: { razorpayPaymentId: failedPayment.id } });

    return {
      paymentId: updatedPayment.id,
      invoiceId,
      status: updatedPayment.status,
      razorpayPaymentId: updatedPayment.razorpayPaymentId,
      reconciled: true,
    };
  }

  const updatedPayment = await prisma.payment.update({
    where: { id: payment.id },
    data: { lastCheckedAt: new Date() },
  });

  return {
    paymentId: updatedPayment.id,
    invoiceId,
    status: updatedPayment.status,
    razorpayPaymentId: updatedPayment.razorpayPaymentId,
    reconciled: false,
  };
}

export async function reconcileOutstandingPayments(): Promise<number> {
  const payments = await prisma.payment.findMany({
    where: {
      status: {
        in: [PaymentStatus.CREATED, PaymentStatus.PENDING, PaymentStatus.EXPIRED],
      },
    },
    select: { invoiceId: true },
    distinct: ["invoiceId"],
    take: 100,
  });

  const results = await Promise.allSettled(
    payments.map((payment) => reconcilePayment(payment.invoiceId))
  );

  return results.filter((result) => result.status === "fulfilled").length;
}
