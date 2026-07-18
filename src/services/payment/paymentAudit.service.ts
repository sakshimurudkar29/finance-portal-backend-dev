import { PaymentEventSource, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";

export async function recordPaymentEvent(input: {
  paymentId: string;
  previousStatus?: PaymentStatus | null;
  status: PaymentStatus;
  source: PaymentEventSource;
  message?: string;
  metadata?: Prisma.InputJsonValue;
}) {
  return prisma.paymentEvent.create({ data: input });
}
