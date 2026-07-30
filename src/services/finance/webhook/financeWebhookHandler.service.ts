import { WebhookDispatchRequest, WebhookDispatchResponse, WebhookEvent, WebhookHandler, WebhookSource } from "../../../types/webhook";
import { getIO } from "../../../lib/socket";

const source: WebhookSource = "FINANCE";

const supportedEvents: WebhookEvent[] = [
  "EXPENSE_CREATED",
  "EXPENSE_UPDATED",
  "INVOICE_CREATED",
  "INVOICE_UPDATED",
  "INVOICE_PAID",
  "PAYMENT_CREATED",
  "PAYMENT_UPDATED",
  "PAYMENT_SUCCESS",
  "PAYMENT_FAILED",
  "CUSTOM",
];

export class FinanceWebhookHandler implements WebhookHandler {
  source = source;

  supports(event: WebhookEvent) {
    return supportedEvents.includes(event);
  }

  async process(input: WebhookDispatchRequest): Promise<WebhookDispatchResponse> {
    const io = getIO();
    const payload = {
      organizationId: input.organizationId,
      source: input.source,
      event: input.event,
      requestId: input.requestId,
      receivedAt: input.receivedAt,
      payload: input.payload,
    };

    io.to(`org:${input.organizationId}`).emit("finance:refresh", payload);
    io.to(`org:${input.organizationId}`).emit("dashboard:refresh", payload);

    return {
      success: true,
      processed: true,
      message: "Finance webhook processed.",
      data: payload,
    };
  }
}

export const financeWebhookHandler = new FinanceWebhookHandler();
