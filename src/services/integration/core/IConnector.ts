// ────────────────────────────────────────────────────────────────────────────
// IConnector.ts — Universal Integration Engine: Core Contract Surface
// ────────────────────────────────────────────────────────────────────────────
//
// These interfaces define the SHAPE of a connector, NOT the behavior.
// Implementations live in per-provider modules (e.g., connectors/hubspot/).
//
// Design invariants:
//   • Zero hardcoded secrets — credentials are always injected at runtime
//   • Transport-agnostic — no Axios/fetch types leak into the contract
//   • Discriminated unions on `authType` for compile-time exhaustiveness
// ────────────────────────────────────────────────────────────────────────────

import { z } from "zod";

// ────────────────────────────────────────────────────────────────────────────
// 1. Authentication Credential Schemas (Zod-first, types derived)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Supported authentication strategies.
 * Extend this union when adding OAuth2, HMAC, mTLS, etc.
 */
export const AuthType = {
  API_KEY: "api_key",
  BEARER: "bearer",
  BASIC:  "basic",
  OAUTH2: "oauth2",
  NONE:   "none",
} as const;

export type AuthType = (typeof AuthType)[keyof typeof AuthType];

// --- Per-strategy credential shapes ---

export const ApiKeyCredentialSchema = z.object({
  authType:    z.literal(AuthType.API_KEY),
  /** The header or query-param name to inject (e.g. "X-Api-Key", "api_key") */
  keyName:     z.string().min(1),
  /** The secret value — NEVER hardcoded, always injected from encrypted store */
  keyValue:    z.string().min(1),
  /** Where to attach the key. Defaults to "header". */
  placement:   z.enum(["header", "query"]).default("header"),
});

export const BearerCredentialSchema = z.object({
  authType: z.literal(AuthType.BEARER),
  /** The raw token value — injected at runtime from credential vault */
  token:    z.string().min(1),
});

export const BasicCredentialSchema = z.object({
  authType: z.literal(AuthType.BASIC),
  username: z.string().min(1),
  password: z.string().min(1),
});

export const OAuth2CredentialSchema = z.object({
  authType:     z.literal(AuthType.OAUTH2),
  /** The current access token — may be expired, the adapter handles refresh */
  accessToken:  z.string().min(1),
  /** Long-lived refresh token used to obtain new access tokens */
  refreshToken: z.string().min(1),
  /** Provider's token endpoint (e.g. "https://oauth2.googleapis.com/token") */
  tokenUrl:     z.string().url(),
  /** OAuth2 application client ID */
  clientId:     z.string().min(1),
  /** OAuth2 application client secret */
  clientSecret: z.string().min(1),
  /** ISO 8601 timestamp when the current accessToken expires */
  expiresAt:    z.string().datetime(),
  /** Optional space-delimited scopes to include in the refresh request */
  scopes:       z.string().optional(),
});

export const NoAuthCredentialSchema = z.object({
  authType: z.literal(AuthType.NONE),
});

/**
 * Discriminated union of all credential shapes.
 * The `authType` discriminant drives compile-time exhaustiveness in the
 * AuthAdapter resolver — add a new strategy and the compiler forces you
 * to handle it everywhere.
 */
export const CredentialSchema = z.discriminatedUnion("authType", [
  ApiKeyCredentialSchema,
  BearerCredentialSchema,
  BasicCredentialSchema,
  OAuth2CredentialSchema,
  NoAuthCredentialSchema,
]);

export type ApiKeyCredential = z.infer<typeof ApiKeyCredentialSchema>;
export type BearerCredential = z.infer<typeof BearerCredentialSchema>;
export type BasicCredential  = z.infer<typeof BasicCredentialSchema>;
export type OAuth2Credential = z.infer<typeof OAuth2CredentialSchema>;
export type NoAuthCredential = z.infer<typeof NoAuthCredentialSchema>;
export type Credential       = z.infer<typeof CredentialSchema>;

// ────────────────────────────────────────────────────────────────────────────
// 2. HTTP Request / Response Contracts
// ────────────────────────────────────────────────────────────────────────────

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

/**
 * Transport-agnostic request descriptor.
 * Connectors build this; the HttpExecutionService consumes it.
 */
export interface ConnectorRequestConfig {
  /** Fully-qualified URL (base + path already resolved by the connector) */
  url:      string;
  method:   HttpMethod;
  headers?: Record<string, string>;
  /** Query parameters — merged with any auth-injected params */
  params?:  Record<string, string | number | boolean>;
  /** Request body — only meaningful for POST / PUT / PATCH */
  body?:    unknown;
  /**
   * Per-request timeout override in milliseconds.
   * Falls back to the connector-level default if omitted.
   */
  timeoutMs?: number;
}

/**
 * Normalized response envelope returned by the HttpExecutionService.
 * Deliberately minimal — connectors parse `data` into their own domain types.
 */
export interface ConnectorResponse<T = unknown> {
  status:     number;
  statusText: string;
  headers:    Record<string, string>;
  data:       T;
  /** Wall-clock request duration for observability */
  durationMs: number;
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Error Classification
// ────────────────────────────────────────────────────────────────────────────

/**
 * Granular error categories so retry/circuit-breaker logic can make
 * informed decisions without parsing status codes everywhere.
 */
export const HttpErrorCategory = {
  /** 400-level errors (excluding 429) — caller's fault, do NOT retry */
  CLIENT_ERROR:     "CLIENT_ERROR",
  /** 401 / 403 — credential or permission issue */
  AUTH_ERROR:       "AUTH_ERROR",
  /** 429 — back off and retry with exponential delay */
  RATE_LIMITED:     "RATE_LIMITED",
  /** 5xx — upstream fault, safe to retry with backoff */
  SERVER_ERROR:     "SERVER_ERROR",
  /** ECONNABORTED / ETIMEDOUT — network-layer failure */
  TIMEOUT:          "TIMEOUT",
  /** DNS, TLS, socket errors — infrastructure issue */
  NETWORK_ERROR:    "NETWORK_ERROR",
  /** Catch-all for unclassifiable errors */
  UNKNOWN:          "UNKNOWN",
} as const;

export type HttpErrorCategory = (typeof HttpErrorCategory)[keyof typeof HttpErrorCategory];

// ────────────────────────────────────────────────────────────────────────────
// 4. Connector Configuration
// ────────────────────────────────────────────────────────────────────────────

/**
 * Static configuration for a connector instance.
 * Typically hydrated from the database and cached per-tenant.
 */
export interface ConnectorConfig {
  /** Human-readable identifier (e.g. "hubspot", "salesforce", "custom-erp") */
  connectorId:    string;
  /** Display name for logs and UI */
  displayName:    string;
  /** Base URL for the external API (e.g. "https://api.hubspot.com") */
  baseUrl:        string;
  /** Default timeout for all requests in milliseconds */
  defaultTimeoutMs: number;
  /** Credentials — injected from encrypted store, NEVER hardcoded */
  credential:     Credential;
  /** Optional static headers applied to every request (e.g. Accept, User-Agent) */
  defaultHeaders?: Record<string, string>;
}

// ────────────────────────────────────────────────────────────────────────────
// 5. Core Connector Interface
// ────────────────────────────────────────────────────────────────────────────

/**
 * The contract every connector implementation must fulfill.
 *
 * Design notes:
 *   • `testConnection()` is mandatory — used by the UI "Test" button and
 *      health-check cron jobs to validate credentials before going live.
 *   • `executeRequest()` is the generic escape hatch — connectors can
 *      expose higher-level methods (getContacts, createDeal) that
 *      internally delegate here.
 *   • `getConfig()` exposes the connector's runtime config for logging
 *      and diagnostics WITHOUT leaking raw secrets.
 */
export interface IConnector {
  /**
   * Execute an arbitrary HTTP request through this connector's
   * authenticated pipeline.
   */
  executeRequest<T = unknown>(
    request: ConnectorRequestConfig,
  ): Promise<ConnectorResponse<T>>;

  /**
   * Validate that the connector's credentials and base URL are functional.
   * Returns `true` if a lightweight probe (e.g. GET /me, GET /health)
   * succeeds. Throws a classified error on failure.
   */
  testConnection(): Promise<boolean>;

  /**
   * Return the connector's runtime configuration.
   * Implementations MUST redact secrets before returning.
   */
  getConfig(): ConnectorConfig;
}
