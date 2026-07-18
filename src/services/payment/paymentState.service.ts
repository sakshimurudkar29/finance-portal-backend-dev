import { Payment, PaymentEventSource, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";

const transitions: Record<PaymentStatus, readonly PaymentStatus[]> = {
  CREATED: [PaymentStatus.PENDING, PaymentStatus.PAID, PaymentStatus.FAILED, PaymentStatus.EXPIRED],
  PENDING: [PaymentStatus.AUTHORIZED, PaymentStatus.PAID, PaymentStatus.FAILED, PaymentStatus.EXPIRED],
  AUTHORIZED: [PaymentStatus.PAID, PaymentStatus.FAILED, PaymentStatus.EXPIRED],
  PAID: [PaymentStatus.REFUNDED],
  FAILED: [],
  EXPIRED: [PaymentStatus.PAID, PaymentStatus.FAILED],
  CANCELLED: [],
  REFUNDED: [],
};

export async function changePaymentStatus(input: {
  paymentId: string;
  newStatus: PaymentStatus;
  source: PaymentEventSource;
  message: string;
  data?: Omit<Prisma.PaymentUpdateManyMutationInput, "status">;
  metadata?: Prisma.InputJsonValue;
}): Promise<Payment> {
  return prisma.$transaction(async (tx) => {
    const current = await tx.payment.findUnique({ where: { id: input.paymentId } });
    if (!current) throw new Error("Payment not found.");
    if (current.status === input.newStatus) return current;
    if (!transitions[current.status].includes(input.newStatus)) {
      throw new Error(`Invalid payment transition: ${current.status} -> ${input.newStatus}`);
    }

    const result = await tx.payment.updateMany({
      where: { id: current.id, status: current.status },
      data: { ...input.data, status: input.newStatus },
    });
    if (result.count !== 1) throw new Error("Payment was updated concurrently; retry the operation.");

    const updated = await tx.payment.findUniqueOrThrow({ where: { id: current.id } });
    await tx.paymentEvent.create({
      data: {
        paymentId: current.id,
        previousStatus: current.status,
        status: input.newStatus,
        source: input.source,
        message: input.message,
        metadata: input.metadata,
      },
    });
    return updated;
  });
}
