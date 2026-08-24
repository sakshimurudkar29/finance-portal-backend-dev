export const IntegrationProvider = {
  HUBSPOT: "HUBSPOT",
  SALESFORCE: "SALESFORCE",
  ZOHO: "ZOHO",
  SHOPIFY: "SHOPIFY",
  STRIPE: "STRIPE",
  RAZORPAY: "RAZORPAY",
  GOOGLE_WORKSPACE: "GOOGLE_WORKSPACE",
  META_WHATSAPP: "META_WHATSAPP",
  SLACK: "SLACK",
  CUSTOM_WEBHOOK: "CUSTOM_WEBHOOK",
  CUSTOM_API: "CUSTOM_API",
} as const;
export type IntegrationProvider = (typeof IntegrationProvider)[keyof typeof IntegrationProvider];

export const IntegrationCategory = {
  CRM: "CRM",
  ERP: "ERP",
  ACCOUNTING: "ACCOUNTING",
  MARKETING: "MARKETING",
  COMMUNICATION: "COMMUNICATION",
  ECOMMERCE: "ECOMMERCE",
  PAYMENT: "PAYMENT",
  STORAGE: "STORAGE",
  CUSTOM: "CUSTOM",
} as const;
export type IntegrationCategory = (typeof IntegrationCategory)[keyof typeof IntegrationCategory];

export const IntegrationStatus = {
  ACTIVE: "ACTIVE",
  INACTIVE: "INACTIVE",
  PENDING_AUTH: "PENDING_AUTH",
  ERROR: "ERROR",
  PAUSED: "PAUSED",
  DISCONNECTED: "DISCONNECTED",
} as const;
export type IntegrationStatus = (typeof IntegrationStatus)[keyof typeof IntegrationStatus];

export const IntegrationAuthType = {
  OAUTH2: "OAUTH2",
  API_KEY: "API_KEY",
  BEARER_TOKEN: "BEARER_TOKEN",
  BASIC_AUTH: "BASIC_AUTH",
  WEBHOOK_SECRET: "WEBHOOK_SECRET",
  CUSTOM: "CUSTOM",
} as const;
export type IntegrationAuthType = (typeof IntegrationAuthType)[keyof typeof IntegrationAuthType];

export const SyncDirection = {
  INBOUND: "INBOUND",
  OUTBOUND: "OUTBOUND",
  BIDIRECTIONAL: "BIDIRECTIONAL",
} as const;
export type SyncDirection = (typeof SyncDirection)[keyof typeof SyncDirection];

export const SyncTrigger = {
  MANUAL: "MANUAL",
  SCHEDULED: "SCHEDULED",
  WEBHOOK: "WEBHOOK",
  SYSTEM: "SYSTEM",
} as const;
export type SyncTrigger = (typeof SyncTrigger)[keyof typeof SyncTrigger];

export const SyncStatus = {
  PENDING: "PENDING",
  RUNNING: "RUNNING",
  SUCCESS: "SUCCESS",
  PARTIAL_SUCCESS: "PARTIAL_SUCCESS",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
} as const;
export type SyncStatus = (typeof SyncStatus)[keyof typeof SyncStatus];

export const WebhookEventStatus = {
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  PROCESSED: "PROCESSED",
  FAILED: "FAILED",
  IGNORED: "IGNORED",
} as const;
export type WebhookEventStatus = (typeof WebhookEventStatus)[keyof typeof WebhookEventStatus];
