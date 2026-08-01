import { Request } from "express";

export const WEBHOOK_SOURCES = [
  "CRM",
  "FACEBOOK",
  "GOOGLE",
  "WEBSITE",
  "FINANCE",
  "PAYMENTS",
  "INVOICE",
  "HR",
  "ATTENDANCE",
  "EMPLOYEE",
  "LEAVE",
  "PROJECT",
  "TASK",
  "MEETING",
  "MARKETING",
  "COMMUNICATION",
  "NOTIFICATION",
  "DASHBOARD",
  "ANALYTICS",
  "INSIGHTS",
] as const;

export type WebhookSource =
  (typeof WEBHOOK_SOURCES)[number];

export const WEBHOOK_EVENTS = [
  "LEAD_CREATED",
  "LEAD_UPDATED",
  "LEAD_DELETED",

  "CONTACT_CREATED",
  "CONTACT_UPDATED",

  "COMPANY_CREATED",
  "COMPANY_UPDATED",

  "DEAL_CREATED",
  "DEAL_UPDATED",
  "DEAL_WON",
  "DEAL_LOST",

  "EXPENSE_CREATED",
  "EXPENSE_UPDATED",

  "INVOICE_CREATED",
  "INVOICE_UPDATED",
  "INVOICE_PAID",

  "PAYMENT_CREATED",
  "PAYMENT_UPDATED",
  "PAYMENT_SUCCESS",
  "PAYMENT_FAILED",

  "EMPLOYEE_CREATED",
  "EMPLOYEE_UPDATED",

  "ATTENDANCE_CREATED",
  "ATTENDANCE_UPDATED",

  "LEAVE_CREATED",
  "LEAVE_UPDATED",
  "LEAVE_APPROVED",

  "PROJECT_CREATED",
  "PROJECT_UPDATED",

  "TASK_CREATED",
  "TASK_UPDATED",
  "TASK_COMPLETED",

  "MEETING_CREATED",
  "MEETING_UPDATED",

  "CAMPAIGN_CREATED",
  "CAMPAIGN_UPDATED",

  "MESSAGE_CREATED",
  "NOTIFICATION_CREATED",

  "DASHBOARD_REFRESH",
  "ANALYTICS_REFRESH",

  "CUSTOM",
] as const;

export type WebhookEvent =
  (typeof WEBHOOK_EVENTS)[number];

export interface WebhookHeaders {
  authorization?: string;
  signature?: string;
  source?: string;
  event?: string;
  timestamp?: string;
  requestId?: string;
}

export interface WebhookContext {
  requestId: string;
  organizationId: string;
  source: WebhookSource;
  event: WebhookEvent;
  receivedAt: Date;
  signature: string;
}

export interface WebhookRequest<T = unknown>
  extends Request {
  body: T;

  webhook?: WebhookContext;
}

export interface WebhookDispatchRequest<
  T = unknown
> {
  organizationId: string;

  source: WebhookSource;

  event: WebhookEvent;

  payload: T;

  requestId: string;

  receivedAt: Date;
}

export interface WebhookDispatchResponse {
  success: boolean;

  processed: boolean;

  message: string;

  data?: unknown;
}

export interface WebhookHandler<
  T = unknown
> {
  source: WebhookSource;

  supports(
    event: WebhookEvent
  ): boolean;

  process(
    input: WebhookDispatchRequest<T>
  ): Promise<WebhookDispatchResponse>;
}

export interface RegisteredWebhook {
  source: WebhookSource;

  handler: WebhookHandler;
}

export interface WebhookRegistry {
  register(
    handler: WebhookHandler
  ): void;

  resolve(
    source: WebhookSource
  ): WebhookHandler | undefined;

  handlers(): RegisteredWebhook[];
}

export interface WebhookValidationResult {
  valid: boolean;

  message?: string;
}

export interface WebhookAuthResult {
  valid: boolean;

  organizationId?: string;

  message?: string;
}

export interface WebhookProcessResult {
  success: boolean;

  processed: boolean;

  requestId: string;

  source: WebhookSource;

  event: WebhookEvent;

  data?: unknown;

  error?: string;
}

export interface WebhookResponseBody {
  success: boolean;

  requestId: string;

  message: string;

  data?: unknown;
}

export interface WebhookErrorResponse {
  success: false;

  requestId: string;

  error: string;
}