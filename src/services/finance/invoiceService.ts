import { prisma } from "../../lib/prisma";
import { InvoiceStatus } from "@prisma/client";


type InvoiceItem = {
  quantity: number;
  price: number;
};

type Invoice = {
  items: InvoiceItem[];
};

export function calculateInvoiceTotals(invoice: Invoice) {
  const subtotal = invoice.items.reduce(
    (sum, item) => sum + item.quantity * item.price,
    0
  );

  const tax = subtotal * 0.18;

  const grandTotal = subtotal + tax;

  return {
    subtotal,
    tax,
    grandTotal,
  };
}

export async function updateInvoiceStatus(
  invoiceId: string,
  status: InvoiceStatus
) {
  return prisma.invoice.update({
    where: {
      id: invoiceId,
    },
    data: {
      status,
    },
  });
}