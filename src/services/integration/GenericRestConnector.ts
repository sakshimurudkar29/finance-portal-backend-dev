// ────────────────────────────────────────────────────────────────────────────
// GenericRestConnector.ts — Universal REST Connector Implementation
// ────────────────────────────────────────────────────────────────────────────
//
// This is the MAIN connector class that concrete integrations will
// instantiate (NOT subclass). It is fully configuration-driven:
//
//   const connector = new GenericRestConnector({
//     config:     { connectorId: "hubspot", baseUrl: "...", credential: ... },
//     pagination: { type: "cursor", nextCursorPath: "paging.next.after", ... },
//     dataPath:   "results",
//     testEndpoint: { path: "/crm/v3/objects/contacts", method: "GET" },
//   });
//
// Design invariants:
//   • Zero hardcoded secrets — everything flows through ConnectorConfig
//   • Pagination-agnostic — strategy is injected via config
//   • Safety-bounded — maxPages and maxRecords prevent runaway loops
//   • Errors bubble as HttpExecutionError (from Phase 1) — no swallowing
//   • Secrets are redacted in getConfig() — safe for logs and diagnostics
// ────────────────────────────────────────────────────────────────────────────

import { z } from "zod";
import { logger } from "../../shared/logger";
import { AppError, ErrorCode } from "../../shared/error";

import type {
  IConnector,
  ConnectorConfig,
  ConnectorRequestConfig,
  ConnectorResponse,
  HttpMethod,
} from "./core/IConnector";
import {
  HttpExecutionService,
  httpExecutionService,
  HttpExecutionError,
} from "./core/HttpExecutionService";
import type {
  IPaginationStrategy,
  PaginationConfig,
  PaginationState,
} from "./core/PaginationStrategy";
import {
  resolvePaginationStrategy,
  PaginationConfigSchema,
  getByPath,
} from "./core/PaginationStrategy";

// ────────────────────────────────────────────────────────────────────────────
// 1. Configuration Schema
// ────────────────────────────────────────────────────────────────────────────

/** Defines a lightweight endpoint for connection testing */
const TestEndpointSchema = z.object({
  /** Relative path from baseUrl (e.g. "/v1/me", "/health") */
  path:    z.string().min(1),
  /** HTTP method — typically GET */
  method:  z.enum(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]).default("GET"),
  /** Optional headers specific to the test probe */
  headers: z.record(z.string()).optional(),
  /** Optional params specific to the test probe */
  params:  z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
});

type TestEndpoint = z.infer<typeof TestEndpointSchema>;

/**
 * Safety limits to prevent runaway pagination loops.
 * These can be overridden per-connector but have sane defaults.
 */
const FetchLimitsSchema = z.object({
  /** Maximum number of pagination iterations (default: 100) */
  maxPages:   z.number().int().min(1).default(100),
  /** Maximum total records to fetch before stopping (default: 10,000) */
  maxRecords: z.number().int().min(1).default(10_000),
  /** Delay in ms between pagination requests to avoid hammering the API */
  interPageDelayMs: z.number().int().min(0).default(0),
});

type FetchLimits = z.infer<typeof FetchLimitsSchema>;

/**
 * Full configuration for a GenericRestConnector instance.
 */
export interface GenericRestConnectorOptions {
  /** Core connector configuration (credentials, baseUrl, timeout, etc.) */
  config:          ConnectorConfig;
  /** Pagination strategy configuration */
  pagination:      PaginationConfig;
  /**
   * Dot-separated path to the records array in the API response body.
   * (e.g. "data", "results", "response.leads", "items")
   * If the API returns a raw array at the root, leave this undefined.
   */
  dataPath?:       string;
  /**
   * A lightweight endpoint used by `testConnection()` to verify
   * that credentials and base URL are valid.
   */
  testEndpoint:    TestEndpoint;
  /** Safety limits for paginated fetching */
  fetchLimits?:    Partial<FetchLimits>;
  /**
   * The HttpExecutionService instance to use. Defaults to the
   * singleton. Override in tests to inject a mock.
   */
  httpService?:    HttpExecutionService;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. Paginated Fetch Result
// ────────────────────────────────────────────────────────────────────────────

/**
 * The result envelope returned by `fetchRecords()`.
 * Contains the aggregated records plus metadata about the fetch operation.
 */
export interface PaginatedFetchResult<T = unknown> {
  /** All records collected across all pages */
  records:           T[];
  /** Total number of records fetched */
  totalFetched:      number;
  /** Number of API requests made (pages fetched) */
  pagesRequested:    number;
  /** Total wall-clock time for the entire paginated fetch */
  totalDurationMs:   number;
  /** Whether fetching was terminated early due to safety limits */
  truncated:         boolean;
  /** If truncated, which limit was hit */
  truncationReason?: "maxPages" | "maxRecords";
  /** The final pagination state (useful for resumable fetching) */
  finalState:        PaginationState;
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Secret Redaction Utility
// ────────────────────────────────────────────────────────────────────────────

const REDACTED = "••••••••";

/**
 * Create a deep copy of the connector config with all secret values
 * replaced by a redaction marker. Safe for logging and diagnostics.
 */
function redactConfig(config: ConnectorConfig): ConnectorConfig {
  const { credential, ...rest } = config;

  switch (credential.authType) {
    case "api_key":
      return {
        ...rest,
        credential: { ...credential, keyValue: REDACTED },
      };
    case "bearer":
      return {
        ...rest,
        credential: { ...credential, token: REDACTED },
      };
    case "basic":
      return {
        ...rest,
        credential: { ...credential, username: REDACTED, password: REDACTED },
      };
    case "oauth2":
      return {
        ...rest,
        credential: {
          ...credential,
          accessToken:  REDACTED,
          refreshToken: REDACTED,
          clientSecret: REDACTED,
        },
      };
    case "none":
      return { ...rest, credential };
    default:
      return { ...rest, credential };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 4. GenericRestConnector — The Universal REST Connector
// ────────────────────────────────────────────────────────────────────────────

export class GenericRestConnector implements IConnector {
  private readonly connectorConfig: ConnectorConfig;
  private readonly paginationStrategy: IPaginationStrategy;
  private readonly dataPath: string | undefined;
  private readonly testEndpoint: TestEndpoint;
  private readonly fetchLimits: FetchLimits;
  private readonly httpService: HttpExecutionService;

  constructor(options: GenericRestConnectorOptions) {
    // Validate pagination config at construction time — fail fast
    const validatedPagination = PaginationConfigSchema.parse(options.pagination);

    this.connectorConfig    = options.config;
    this.paginationStrategy = resolvePaginationStrategy(validatedPagination);
    this.dataPath           = options.dataPath;
    this.testEndpoint       = TestEndpointSchema.parse(options.testEndpoint);
    this.httpService        = options.httpService ?? httpExecutionService;

    // Merge user-provided fetch limits with defaults
    this.fetchLimits = FetchLimitsSchema.parse(options.fetchLimits ?? {});

    logger.info(
      {
        connectorId: this.connectorConfig.connectorId,
        pagination:  this.paginationStrategy.type,
        dataPath:    this.dataPath ?? "(root)",
        maxPages:    this.fetchLimits.maxPages,
        maxRecords:  this.fetchLimits.maxRecords,
      },
      "GenericRestConnector initialized",
    );
  }

  // ──────────────────────────────────────────────────────────────────────────
  // IConnector.executeRequest — Single request passthrough
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Execute a single HTTP request through the authenticated pipeline.
   * This is the low-level escape hatch — prefer `fetchRecords()` for
   * paginated data retrieval.
   */
  async executeRequest<T = unknown>(
    request: ConnectorRequestConfig,
  ): Promise<ConnectorResponse<T>> {
    return this.httpService.execute<T>(this.connectorConfig, request);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // IConnector.testConnection — Lightweight credential probe
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Verify that the connector's credentials and base URL are functional
   * by executing a lightweight probe request.
   *
   * The test endpoint is configured per-connector (e.g. GET /v1/me for
   * Hubspot, GET /users/self for Zoho). A 2xx response = success.
   *
   * @returns `true` if the probe succeeds
   * @throws HttpExecutionError on auth failure, timeout, or network error
   * @throws AppError if the connector is misconfigured
   */
  async testConnection(): Promise<boolean> {
    const { connectorId } = this.connectorConfig;

    logger.info({ connectorId }, "Testing connector connection...");

    try {
      const request: ConnectorRequestConfig = {
        url:     this.buildUrl(this.testEndpoint.path),
        method:  this.testEndpoint.method as HttpMethod,
        headers: this.testEndpoint.headers,
        params:  this.testEndpoint.params,
      };

      const response = await this.httpService.execute(
        this.connectorConfig,
        request,
      );

      logger.info(
        {
          connectorId,
          status:     response.status,
          durationMs: response.durationMs,
        },
        "Connector connection test successful",
      );

      return true;
    } catch (error) {
      // Let HttpExecutionError bubble up with its classification intact.
      // Wrap anything else in an AppError for consistent error handling.
      if (error instanceof HttpExecutionError) {
        logger.error(
          {
            connectorId,
            category: error.category,
            statusCode: error.statusCode,
          },
          `Connector connection test failed: ${error.message}`,
        );
        throw error;
      }

      throw new AppError(
        ErrorCode.EXTERNAL_API_ERROR,
        `Connection test failed for ${connectorId}: ${error instanceof Error ? error.message : "Unknown error"}`,
        502,
        { connectorId },
      );
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // IConnector.getConfig — Redacted config for diagnostics
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Return the connector's runtime configuration with all secrets redacted.
   * Safe for logging, admin UIs, and diagnostic endpoints.
   */
  getConfig(): ConnectorConfig {
    return redactConfig(this.connectorConfig);
  }

  // ──────────────────────────────────────────────────────────────────────────
  // fetchRecords — Paginated Data Retrieval
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Fetch records from the external API with automatic pagination.
   *
   * This is the primary method for data retrieval. It:
   *   1. Initializes the pagination state
   *   2. Loops: inject params → execute → extract records → compute next state
   *   3. Stops when: hasMore = false, maxPages hit, or maxRecords hit
   *   4. Returns all collected records plus fetch metadata
   *
   * @param endpointPath - Relative path from baseUrl (e.g. "/v2/contacts")
   * @param options      - Optional overrides for method, headers, params, body
   * @returns PaginatedFetchResult with all records and operation metadata
   * @throws HttpExecutionError on any API-level failure (errors are NOT swallowed)
   */
  async fetchRecords<T = unknown>(
    endpointPath: string,
    options?: {
      method?:  HttpMethod;
      headers?: Record<string, string>;
      params?:  Record<string, string | number | boolean>;
      body?:    unknown;
    },
  ): Promise<PaginatedFetchResult<T>> {
    const { connectorId } = this.connectorConfig;
    const { maxPages, maxRecords, interPageDelayMs } = this.fetchLimits;
    const startTime = Date.now();

    let state        = this.paginationStrategy.initialState();
    let pagesRequested = 0;
    const allRecords: T[] = [];
    let truncated    = false;
    let truncationReason: PaginatedFetchResult["truncationReason"];

    logger.info(
      {
        connectorId,
        endpointPath,
        paginationType: this.paginationStrategy.type,
        maxPages,
        maxRecords,
      },
      "Starting paginated fetch",
    );

    while (state.hasMore) {
      // ── Safety check: max pages ─────────────────────────────────────
      if (pagesRequested >= maxPages) {
        truncated = true;
        truncationReason = "maxPages";
        logger.warn(
          { connectorId, pagesRequested, maxPages },
          "Paginated fetch truncated: maxPages limit reached",
        );
        break;
      }

      // ── Safety check: max records ───────────────────────────────────
      if (allRecords.length >= maxRecords) {
        truncated = true;
        truncationReason = "maxRecords";
        logger.warn(
          { connectorId, totalFetched: allRecords.length, maxRecords },
          "Paginated fetch truncated: maxRecords limit reached",
        );
        break;
      }

      // ── Build the base request ──────────────────────────────────────
      const baseRequest: ConnectorRequestConfig = {
        url:     this.buildUrl(endpointPath),
        method:  options?.method ?? "GET",
        headers: options?.headers,
        params:  options?.params,
        body:    options?.body,
      };

      // ── Inject pagination params ────────────────────────────────────
      const paginatedRequest = this.paginationStrategy.applyToRequest(
        baseRequest,
        state,
      );

      // ── Execute the request ─────────────────────────────────────────
      const response = await this.httpService.execute<unknown>(
        this.connectorConfig,
        paginatedRequest,
      );

      pagesRequested++;

      // ── Extract records from the response ───────────────────────────
      const rawRecords = this.extractRecords(response);

      logger.debug(
        {
          connectorId,
          page:      pagesRequested,
          returned:  rawRecords.length,
          cumulative: allRecords.length + rawRecords.length,
          durationMs: response.durationMs,
        },
        "Fetched page of records",
      );

      allRecords.push(...(rawRecords as T[]));

      // ── Compute next pagination state ───────────────────────────────
      state = this.paginationStrategy.extractNextState(
        response,
        state,
        rawRecords,
      );

      // ── Inter-page delay (rate-limit courtesy) ──────────────────────
      if (state.hasMore && interPageDelayMs > 0) {
        await this.delay(interPageDelayMs);
      }
    }

    const totalDurationMs = Date.now() - startTime;

    logger.info(
      {
        connectorId,
        totalFetched: allRecords.length,
        pagesRequested,
        totalDurationMs,
        truncated,
        truncationReason,
      },
      "Paginated fetch complete",
    );

    return {
      records:         allRecords,
      totalFetched:    allRecords.length,
      pagesRequested,
      totalDurationMs,
      truncated,
      truncationReason,
      finalState:      state,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private Helpers
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Build a fully-qualified URL from the connector's base URL and a
   * relative path. Handles trailing/leading slash normalization.
   */
  private buildUrl(path: string): string {
    const base = this.connectorConfig.baseUrl.replace(/\/+$/, "");
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    return `${base}${cleanPath}`;
  }

  /**
   * Extract the records array from a response body using the configured
   * `dataPath`. If no dataPath is configured, expects the response body
   * to be an array directly.
   *
   * @throws AppError if the extracted value is not an array
   */
  private extractRecords(response: ConnectorResponse): unknown[] {
    const { connectorId } = this.connectorConfig;

    let records: unknown;

    if (this.dataPath) {
      records = getByPath(response.data, this.dataPath);
    } else {
      records = response.data;
    }

    // If the response is empty or the path resolved to nothing, treat as empty page
    if (records === null || records === undefined) {
      return [];
    }

    if (!Array.isArray(records)) {
      throw new AppError(
        ErrorCode.EXTERNAL_API_ERROR,
        `Expected array at dataPath '${this.dataPath ?? "(root)"}' in ${connectorId} response, got ${typeof records}`,
        502,
        {
          connectorId,
          dataPath: this.dataPath,
          actualType: typeof records,
        },
      );
    }

    return records;
  }

  /**
   * Non-blocking delay for inter-page rate-limiting courtesy.
   */
  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
