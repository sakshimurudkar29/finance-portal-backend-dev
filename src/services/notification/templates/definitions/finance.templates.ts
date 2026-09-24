import { NotificationTemplateDefinition } from "../templateTypes";

export const financeTemplates: NotificationTemplateDefinition[] = [
  {
    eventType: "PAYMENT.RECEIVED",
    renderInApp: (event) => ({
      title: "Payment received",
      message: `Payment of $${event.payload?.amount || 0} received`,
      type: "SUCCESS",
    }),
  },
  {
    eventType: "PAYMENT.FAILED",
    renderInApp: (event) => ({
      title: "Payment failed",
      message: `Payment attempt failed for invoice: ${event.payload?.invoiceNumber || ""}`,
      type: "ERROR",
    }),
  },
  {
    eventType: "INVOICE.CREATED",
    renderInApp: (event) => ({
      title: "New invoice created",
      message: `Invoice #${event.payload?.invoiceNumber || "Draft"} created for $${event.payload?.amount || 0}`,
      type: "INFO",
    }),
  },
  {
    eventType: "INVOICE.OVERDUE",
    renderInApp: (event) => ({
      title: "Invoice overdue",
      message: `Invoice #${event.payload?.invoiceNumber || "Draft"} is past its due date`,
      type: "WARNING",
    }),
  },
];
