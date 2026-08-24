import { IntegrationAuthType, IntegrationProvider } from "../types/integration";
import { ConnectorMetadata } from "./connector.types";

/**
 * Canonical Connector Catalog
 * Defines all supported 3rd-party integration connectors and their metadata.
 * This is decoupled from the database state and defines the marketplace offerings.
 */
export const CONNECTOR_CATALOG: readonly ConnectorMetadata[] = [
  {
    provider: IntegrationProvider.HUBSPOT,
    name: "HubSpot",
    description: "Sync contacts, companies, deals, and engagement history with HubSpot CRM.",
    category: "CRM",
    authType: IntegrationAuthType.OAUTH2,
    logo: "/integrations/hubspot.svg",
    available: true,
    documentationUrl: "https://developers.hubspot.com/docs",
    defaultScopes: ["crm.objects.contacts.read", "crm.objects.contacts.write", "crm.objects.deals.read"],
    oauthConfig: {
      authorizationEndpoint: "https://app.hubspot.com/oauth/authorize",
      tokenEndpoint: "https://api.hubapi.com/oauth/v1/token",
      scopes: ["crm.objects.contacts.read", "crm.objects.contacts.write", "crm.objects.deals.read"],
    },
  },
  {
    provider: IntegrationProvider.SALESFORCE,
    name: "Salesforce",
    description: "Bi-directional synchronization of Leads, Accounts, and Opportunities with Salesforce.",
    category: "CRM",
    authType: IntegrationAuthType.OAUTH2,
    logo: "/integrations/salesforce.svg",
    available: true,
    documentationUrl: "https://developer.salesforce.com/docs",
    defaultScopes: ["api", "refresh_token", "offline_access"],
    oauthConfig: {
      authorizationEndpoint: "https://login.salesforce.com/services/oauth2/authorize",
      tokenEndpoint: "https://login.salesforce.com/services/oauth2/token",
      scopes: ["api", "refresh_token", "offline_access"],
    },
  },
  {
    provider: IntegrationProvider.ZOHO,
    name: "Zoho CRM",
    description: "Connect Zoho CRM for multi-entity lead pipeline and account tracking.",
    category: "CRM",
    authType: IntegrationAuthType.OAUTH2,
    logo: "/integrations/zoho.svg",
    available: true,
    documentationUrl: "https://www.zoho.com/crm/developer/docs/",
    defaultScopes: ["ZohoCRM.modules.ALL"],
    oauthConfig: {
      authorizationEndpoint: "https://accounts.zoho.com/oauth/v2/auth",
      tokenEndpoint: "https://accounts.zoho.com/oauth/v2/token",
      scopes: ["ZohoCRM.modules.ALL"],
    },
  },
  {
    provider: IntegrationProvider.STRIPE,
    name: "Stripe",
    description: "Automate customer billing, charge reconciliation, invoice processing, and webhooks.",
    category: "FINANCE",
    authType: IntegrationAuthType.API_KEY,
    logo: "/integrations/stripe.svg",
    available: true,
    documentationUrl: "https://stripe.com/docs/api",
  },
  {
    provider: IntegrationProvider.RAZORPAY,
    name: "Razorpay",
    description: "Collect payments, reconcile customer settlements, and trigger instant payout alerts.",
    category: "FINANCE",
    authType: IntegrationAuthType.API_KEY,
    logo: "/integrations/razorpay.svg",
    available: true,
    documentationUrl: "https://razorpay.com/docs/api",
  },
  {
    provider: IntegrationProvider.SHOPIFY,
    name: "Shopify",
    description: "Sync e-commerce orders, inventory levels, and customer lifetime value metrics.",
    category: "FINANCE",
    authType: IntegrationAuthType.OAUTH2,
    logo: "/integrations/shopify.svg",
    available: true,
    documentationUrl: "https://shopify.dev/docs/api",
    defaultScopes: ["read_orders", "read_customers", "read_products"],
    oauthConfig: {
      authorizationEndpoint: "https://{shop}.myshopify.com/admin/oauth/authorize",
      tokenEndpoint: "https://{shop}.myshopify.com/admin/oauth/access_token",
      scopes: ["read_orders", "read_customers", "read_products"],
    },
  },
  {
    provider: IntegrationProvider.GOOGLE_WORKSPACE,
    name: "Google Workspace",
    description: "Synchronize Gmail conversations, Google Calendar meetings, and team drive assets.",
    category: "COMMUNICATIONS",
    authType: IntegrationAuthType.OAUTH2,
    logo: "/integrations/google-workspace.svg",
    available: true,
    documentationUrl: "https://developers.google.com/workspace",
    defaultScopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/calendar"],
    oauthConfig: {
      authorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      tokenEndpoint: "https://oauth2.googleapis.com/token",
      scopes: ["https://www.googleapis.com/auth/gmail.readonly", "https://www.googleapis.com/auth/calendar"],
    },
  },
  {
    provider: IntegrationProvider.META_WHATSAPP,
    name: "WhatsApp Cloud API",
    description: "Automate outbound template notifications and receive incoming customer chats.",
    category: "COMMUNICATIONS",
    authType: IntegrationAuthType.API_KEY,
    logo: "/integrations/whatsapp.svg",
    available: true,
    documentationUrl: "https://developers.facebook.com/docs/whatsapp/cloud-api",
  },
  {
    provider: IntegrationProvider.SLACK,
    name: "Slack",
    description: "Send real-time alerts, lead notifications, and workflow reminders to Slack channels.",
    category: "COMMUNICATIONS",
    authType: IntegrationAuthType.OAUTH2,
    logo: "/integrations/slack.svg",
    available: true,
    documentationUrl: "https://api.slack.com/docs",
    defaultScopes: ["chat:write", "channels:read"],
    oauthConfig: {
      authorizationEndpoint: "https://slack.com/oauth/v2/authorize",
      tokenEndpoint: "https://slack.com/api/oauth.v2.access",
      scopes: ["chat:write", "channels:read"],
    },
  },
  {
    provider: IntegrationProvider.CUSTOM_WEBHOOK,
    name: "Custom Webhook",
    description: "Ingest generic external JSON webhooks with cryptographic HMAC signature verification.",
    category: "CUSTOM",
    authType: IntegrationAuthType.WEBHOOK_SECRET,
    logo: "/integrations/webhook.svg",
    available: true,
  },
  {
    provider: IntegrationProvider.CUSTOM_API,
    name: "Custom REST API",
    description: "Connect custom internal or 3rd-party REST APIs with bearer token or API key authentication.",
    category: "CUSTOM",
    authType: IntegrationAuthType.API_KEY,
    logo: "/integrations/custom-api.svg",
    available: true,
  },
] as const;

/**
 * Lookup map of connectors by provider for efficient O(1) retrieval.
 */
export const CONNECTOR_CATALOG_MAP = new Map<string, ConnectorMetadata>(
  CONNECTOR_CATALOG.map((c) => [c.provider, c])
);

