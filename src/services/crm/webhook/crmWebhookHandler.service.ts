import { WebhookDispatchRequest, WebhookDispatchResponse, WebhookEvent, WebhookHandler, WebhookSource } from "../../../types/webhook";
import { getIO } from "../../../lib/socket";

const source: WebhookSource = "CRM";

const supportedEvents: WebhookEvent[] = [
  "LEAD_CREATED",
  "LEAD_UPDATED",
  "CONTACT_CREATED",
  "CONTACT_UPDATED",
  "COMPANY_CREATED",
  "COMPANY_UPDATED",
  "DEAL_CREATED",
  "DEAL_UPDATED",
  "DEAL_WON",
  "DEAL_LOST",
  "CUSTOM",
];

export class CrmWebhookHandler implements WebhookHandler {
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

    io.to(`org:${input.organizationId}`).emit("crm:refresh", payload);
    io.to(`org:${input.organizationId}`).emit("dashboard:refresh", payload);

    return {
      success: true,
      processed: true,
      message: "CRM webhook processed.",
      data: payload,
    };
  }
}

export const crmWebhookHandler = new CrmWebhookHandler();
