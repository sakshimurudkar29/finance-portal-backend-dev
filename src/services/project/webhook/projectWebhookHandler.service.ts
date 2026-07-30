import { WebhookDispatchRequest, WebhookDispatchResponse, WebhookEvent, WebhookHandler, WebhookSource } from "../../../types/webhook";
import { getIO } from "../../../lib/socket";

const source: WebhookSource = "PROJECT";

const supportedEvents: WebhookEvent[] = [
  "PROJECT_CREATED",
  "PROJECT_UPDATED",
  "TASK_CREATED",
  "TASK_UPDATED",
  "TASK_COMPLETED",
  "MEETING_CREATED",
  "MEETING_UPDATED",
  "CUSTOM",
];

export class ProjectWebhookHandler implements WebhookHandler {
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

    io.to(`org:${input.organizationId}`).emit("project:refresh", payload);
    io.to(`org:${input.organizationId}`).emit("dashboard:refresh", payload);

    return {
      success: true,
      processed: true,
      message: "Project webhook processed.",
      data: payload,
    };
  }
}

export const projectWebhookHandler = new ProjectWebhookHandler();
