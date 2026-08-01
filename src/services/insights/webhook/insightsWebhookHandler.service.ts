import { WebhookDispatchRequest, WebhookDispatchResponse, WebhookEvent, WebhookHandler, WebhookSource } from "../../../types/webhook";
import { getIO } from "../../../lib/socket";

const source: WebhookSource = "INSIGHTS";

const supportedEvents: WebhookEvent[] = ["CUSTOM"];

export class InsightsWebhookHandler implements WebhookHandler {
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

    io.to(`org:${input.organizationId}`).emit("insights:refresh", payload);
    io.to(`org:${input.organizationId}`).emit("dashboard:refresh", payload);

    return {
      success: true,
      processed: true,
      message: "Insights webhook processed.",
      data: payload,
    };
  }
}

export const insightsWebhookHandler = new InsightsWebhookHandler();
