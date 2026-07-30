import { WebhookDispatchRequest, WebhookDispatchResponse, WebhookEvent, WebhookHandler, WebhookSource } from "../../../types/webhook";
import { getIO } from "../../../lib/socket";

const source: WebhookSource = "ANALYTICS";

const supportedEvents: WebhookEvent[] = ["ANALYTICS_REFRESH", "CUSTOM"];

export class AnalyticsWebhookHandler implements WebhookHandler {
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

    io.to(`org:${input.organizationId}`).emit("analytics:refresh", payload);
    io.to(`org:${input.organizationId}`).emit("dashboard:refresh", payload);

    return {
      success: true,
      processed: true,
      message: "Analytics webhook processed.",
      data: payload,
    };
  }
}

export const analyticsWebhookHandler = new AnalyticsWebhookHandler();
