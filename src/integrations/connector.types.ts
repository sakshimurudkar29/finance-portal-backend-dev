import {
  IntegrationAuthType,
  IntegrationProvider,
  IntegrationStatus,
} from "../types/integration";

/**
 * Frontend Marketplace Categories
 * Dedicated UI categorization separate from internal database categories.
 */
export type ConnectorMarketplaceCategory =
  | "CRM"
  | "FINANCE"
  | "MARKETING"
  | "COMMUNICATIONS"
  | "HR"
  | "PROJECTS"
  | "CUSTOM";

/**
 * Static Connector definition in the catalog.
 */
export interface ConnectorMetadata {
  provider: IntegrationProvider;
  name: string;
  description: string;
  category: ConnectorMarketplaceCategory;
  authType: IntegrationAuthType;
  logo: string;
  available: boolean;
  documentationUrl?: string;
  defaultScopes?: string[];
  oauthConfig?: {
    authorizationEndpoint: string;
    tokenEndpoint: string;
    scopes: string[];
  };
}

/**
 * Action permissions computed per connector and organization.
 */
export interface ConnectorPermissions {
  canConnect: boolean;
  canConfigure: boolean;
  canDisconnect: boolean;
}

/**
 * Connected integration summary embedded inside connector DTO.
 * Excludes all sensitive credentials, secrets, or internal database metadata.
 */
export interface ConnectedIntegrationDTO {
  id: string;
  status: IntegrationStatus;
  isEnabled: boolean;
  lastSyncedAt: string | null;
}

/**
 * Primary DTO for GET /api/integrations/connectors
 */
export interface IntegrationConnectorDTO {
  provider: IntegrationProvider;
  name: string;
  description: string;
  category: ConnectorMarketplaceCategory;
  authType: IntegrationAuthType;
  logo: string;
  available: boolean;
  integration: ConnectedIntegrationDTO | null;
  permissions: ConnectorPermissions;
}

/**
 * Primary DTO for GET /api/integrations (Connected integrations list)
 */
export interface IntegrationListItemDTO {
  id: string;
  provider: IntegrationProvider;
  name: string;
  category: string;
  status: IntegrationStatus;
  isEnabled: boolean;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * Response shape for GET /api/integrations/connectors
 */
export interface MarketplaceConnectorsResponse {
  connectors: IntegrationConnectorDTO[];
}

/**
 * Response shape for GET /api/integrations
 */
export interface OrganizationIntegrationsResponse {
  integrations: IntegrationListItemDTO[];
}

/**
 * Request payload for POST /api/integrations/:provider/connect
 */
export interface ConnectIntegrationRequest {
  name?: string;
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  baseUrl?: string;
  config?: Record<string, unknown>;
  redirectUri?: string;
}

/**
 * Request payload for PATCH /api/integrations/:id
 */
export interface UpdateIntegrationRequest {
  name?: string;
  isEnabled?: boolean;
  status?: IntegrationStatus;
  config?: Record<string, unknown>;
}

