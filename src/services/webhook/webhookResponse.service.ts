import {
  WebhookDispatchResponse,
  WebhookProcessResult,
  WebhookResponseBody,
  WebhookErrorResponse,
} from "../../types/webhook";

class WebhookResponseService {
  success(
    result: WebhookProcessResult
  ): WebhookResponseBody {
    return {
      success: true,

      requestId: result.requestId,

      message: "Webhook processed successfully.",

      data: result.data,
    };
  }

  failure(
    requestId: string,
    error: string
  ): WebhookErrorResponse {
    return {
      success: false,

      requestId,

      error,
    };
  }

  processed(
    requestId: string,
    data?: unknown
  ): WebhookDispatchResponse {
    return {
      success: true,

      processed: true,

      message: "Webhook processed successfully.",

      data,
    };
  }

  ignored(
    requestId: string
  ): WebhookDispatchResponse {
    return {
      success: true,

      processed: false,

      message: `Webhook ${requestId} ignored.`,
    };
  }

  duplicate(
    requestId: string
  ): WebhookDispatchResponse {
    return {
      success: true,

      processed: false,

      message: `Duplicate webhook ${requestId}.`,
    };
  }

  retry(
    requestId: string
  ): WebhookDispatchResponse {
    return {
      success: false,

      processed: false,

      message: `Webhook ${requestId} should be retried.`,
    };
  }
}

export const webhookResponseService =
  new WebhookResponseService();