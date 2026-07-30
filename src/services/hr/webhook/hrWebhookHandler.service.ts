import { WebhookDispatchRequest, WebhookDispatchResponse, WebhookEvent, WebhookHandler, WebhookSource } from "../../../types/webhook";
import { getIO } from "../../../lib/socket";

const source: WebhookSource = "HR";

const supportedEvents: WebhookEvent[] = [
  "EMPLOYEE_CREATED",
  "EMPLOYEE_UPDATED",
  "ATTENDANCE_CREATED",
  "ATTENDANCE_UPDATED",
  "LEAVE_CREATED",
  "LEAVE_UPDATED",
  "LEAVE_APPROVED",
  "CUSTOM",
];

export class HrWebhookHandler implements WebhookHandler {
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

    io.to(`org:${input.organizationId}`).emit("hr:refresh", payload);
    io.to(`org:${input.organizationId}`).emit("dashboard:refresh", payload);

    return {
      success: true,
      processed: true,
      message: "HR webhook processed.",
      data: payload,
    };
  }
}

export const hrWebhookHandler = new HrWebhookHandler();
