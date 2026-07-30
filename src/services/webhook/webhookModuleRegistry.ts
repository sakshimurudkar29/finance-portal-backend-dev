import { webhookDispatcher } from "./webhookDispatcher.service";
import { crmWebhookHandler } from "../crm/webhook/crmWebhookHandler.service";
import { financeWebhookHandler } from "../finance/webhook/financeWebhookHandler.service";
import { hrWebhookHandler } from "../hr/webhook/hrWebhookHandler.service";
import { projectWebhookHandler } from "../project/webhook/projectWebhookHandler.service";
import { dashboardWebhookHandler } from "../dashboard/webhook/dashboardWebhookHandler.service";
import { analyticsWebhookHandler } from "../analytics/webhook/analyticsWebhookHandler.service";
import { marketingWebhookHandler } from "../marketing/webhook/marketingWebhookHandler.service";
import { communicationWebhookHandler } from "../communication/webhook/communicationWebhookHandler.service";
import { insightsWebhookHandler } from "../insights/webhook/insightsWebhookHandler.service";

const handlers = [
  crmWebhookHandler,
  financeWebhookHandler,
  hrWebhookHandler,
  projectWebhookHandler,
  dashboardWebhookHandler,
  analyticsWebhookHandler,
  marketingWebhookHandler,
  communicationWebhookHandler,
  insightsWebhookHandler,
];

export function registerWebhookHandlers() {
  handlers.forEach((handler) => webhookDispatcher.register(handler));
  return handlers.length;
}

registerWebhookHandlers();
