import {
  IntegrationAuthType,
  IntegrationCategory,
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
 * Configuration Field Types for Dynamic Connector Forms
 */
export type ConfigFieldType =
  | "text"
  | "password"
  | "secret"
  | "url"
  | "select"
  | "number"
  | "boolean";

/**
 * Single Configuration Field Definition for Dynamic UI Rendering
 */
export interface ConnectorConfigField {
  name: string;
  label: string;
  type: ConfigFieldType;
  required: boolean;
  placeholder?: string;
  description?: string;
  options?: Array<{ label: string; value: string }>;
  defaultValue?: string | number | boolean;
}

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
  configFields?: ConnectorConfigField[];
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
  configFields?: ConnectorConfigField[];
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
 * Detailed DTO for GET /api/integrations/:id
 */
export interface IntegrationDetailDTO extends IntegrationListItemDTO {
  description?: string | null;
  config?: Record<string, unknown> | null;
  errorCount?: number;
  errorMessage?: string | null;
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
 * Request payload for POST /api/integrations (Direct creation)
 */
export interface CreateIntegrationRequest {
  provider: IntegrationProvider;
  name?: string;
  category?: IntegrationCategory;
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  password?: string;
  customSecrets?: Record<string, string>;
  baseUrl?: string;
  config?: Record<string, unknown>;
  redirectUri?: string;
}

/**
 * Request payload for POST /api/integrations/:provider/connect
 */
export interface ConnectIntegrationRequest {
  name?: string;
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  password?: string;
  customSecrets?: Record<string, string>;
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
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  password?: string;
  customSecrets?: Record<string, string>;
}

/**
 * Request payload for POST /api/integrations/:id/reconnect
 */
export interface ReconnectIntegrationRequest {
  apiKey?: string;
  apiSecret?: string;
  webhookSecret?: string;
  password?: string;
  customSecrets?: Record<string, string>;
  baseUrl?: string;
  config?: Record<string, unknown>;
  redirectUri?: string;
}

/**
 * Request payload for POST /api/integrations/:id/rotate-credentials
 */
export interface RotateCredentialsRequest {
  apiKey?: string;
  accessToken?: string;
  refreshToken?: string;
  webhookSecret?: string;
  clientSecret?: string;
  password?: string;
  customSecrets?: Record<string, string>;
  tokenExpiresAt?: string;
}

/**
 * Request payload for POST /api/integrations/:id/execute
 */
export interface ExecuteConnectorRequest {
  action: string;
  payload?: unknown;
}

/**
 * Response shape for POST /api/integrations/:id/execute
 */
export interface ExecuteConnectorResponseDTO {
  success: boolean;
  integrationId: string;
  provider: string;
  action: string;
  executedAt: string;
  result?: unknown;
}

/**
 * Response shape for POST /api/integrations/:id/sync
 */
export interface SyncIntegrationResponseDTO {
  syncRunId: string;
  integrationId: string;
  provider: IntegrationProvider;
  status: string;
  startedAt: string;
  message: string;
}

/**
 * Supported Data Types for Integration Schema Discovery
 */
export type IntegrationSchemaFieldDataType =
  | "string"
  | "number"
  | "date"
  | "boolean"
  | "lookup";

/**
 * Schema Field Descriptor for Schema Discovery
 */
export interface IntegrationSchemaFieldDTO {
  name: string;
  label: string;
  dataType: IntegrationSchemaFieldDataType;
  isRequired: boolean;
  isReadOnly: boolean;
  isCustom: boolean;
  description?: string;
}

/**
 * Schema Entity Descriptor (e.g., Contact, Deal, Invoice)
 */
export interface IntegrationSchemaEntityDTO {
  name: string;
  label: string;
  fields: IntegrationSchemaFieldDTO[];
}

/**
 * Schema Discovered Field descriptor with complete metadata and sample values.
 */
export interface DiscoveredFieldDTO {
  path: string;
  label: string;
  type: string;
  nullable: boolean;
  required: boolean;
  sampleValue?: unknown;
  nestedPath: string;
  description?: string;
}

/**
 * Discovered Pagination Metadata descriptor.
 */
export interface SchemaPaginationDTO {
  hasNext: boolean;
  nextCursor?: string | null;
  pageSize?: number | null;
  total?: number | null;
}

/**
 * Response shape for GET /api/integrations/:id/schema
 */
export interface IntegrationSchemaResponseDTO {
  success: boolean;
  integrationId: string;
  provider: IntegrationProvider;
  fields: DiscoveredFieldDTO[];
  entities: IntegrationSchemaEntityDTO[];
  recordCount: number | null;
  pagination: SchemaPaginationDTO | null;
  sampledAt: string;
  error?: ConnectionTestError;
}



/**
 * Structured error category for connection test failures.
 * Allows clients to programmatically distinguish failure types.
 */
export type ConnectionTestErrorCategory =
  | "AUTHENTICATION"
  | "TIMEOUT"
  | "NETWORK"
  | "RATE_LIMIT"
  | "CONFIGURATION"
  | "UNKNOWN";

/**
 * Structured error payload for connection test failures.
 */
export interface ConnectionTestError {
  /** Broad failure category. */
  category: ConnectionTestErrorCategory;
  /** Machine-readable error code. */
  code: string;
  /** Human-readable, secret-free explanation. */
  message: string;
  /** Whether retrying the test may succeed. */
  retryable: boolean;
  /** Seconds to wait before retrying, populated for RATE_LIMIT. */
  retryAfterSeconds?: number | null;
}

/**
 * Safe diagnostics payload — never contains credentials or authorization headers.
 */
export interface ConnectionTestDiagnostics {
  provider: string;
  connector: string;
  httpStatus: number | null;
  responseTimeMs: number;
  recordCount: number | null;
}

/**
 * Raw result returned by the connector test adapter.
 * Internal use only — sanitized before returning to the caller.
 */
export interface ConnectorTestRawResult {
  success: boolean;
  httpStatus: number | null;
  responseTimeMs: number;
  recordCount: number | null;
  error?: ConnectionTestError;
}

/**
 * Response shape for POST /api/integrations/:id/test
 * Fully normalized — every attempt produces this shape.
 */
export interface TestIntegrationResponseDTO {
  /** Whether the connection test succeeded. */
  success: boolean;
  integrationId: string;
  provider: string;
  /** "connected" | "failed" | "unsupported" */
  status: "connected" | "failed" | "unsupported";
  /** HTTP status returned by the external provider, or null if no HTTP response. */
  httpStatus: number | null;
  /** Measured time for the connector request in milliseconds. */
  responseTimeMs: number;
  /** Record count returned by provider where applicable, or null. */
  recordCount: number | null;
  /** Safe diagnostic metadata. Never contains credentials. */
  diagnostics: ConnectionTestDiagnostics;
  /** Present only when success is false. */
  error?: ConnectionTestError;
  /** ISO 8601 timestamp of when the test was executed. */
  testedAt: string;
}

