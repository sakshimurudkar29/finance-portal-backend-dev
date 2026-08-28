// ────────────────────────────────────────────────────────────────────────────
// HttpExecutionService.ts — Hardened HTTP Execution Pipeline
// ────────────────────────────────────────────────────────────────────────────
//
// This is the SINGLE exit point for all outbound HTTP traffic in the
// Universal Integration Engine. Every connector funnels through here.
//
// Responsibilities:
//   1. Resolve the auth adapter from the connector's credential
//   2. Inject authentication into the request config (immutably)
//   3. Apply default headers and enforce strict timeouts
//   4. Execute the HTTP request via Axios
//   5. Normalize the response into a ConnectorResponse envelope
//   6. Classify any errors into HttpErrorCategory for upstream retry logic
//
// What this service does NOT do:
//   • Retry logic — that belongs in a RetryPolicy / CircuitBreaker layer
//   • Response parsing — connectors parse `data` into their domain types
//   • Rate-limit queuing — that belongs in a RateLimitManager
//
// This separation keeps the execution service testable and predictable.
// ────────────────────────────────────────────────────────────────────────────

import axios, { AxiosError, AxiosRequestConfig, AxiosResponse } from "axios";
import { logger } from "../../../shared/logger";
import { AppError, ErrorCode } from "../../../shared/error";

import type {
  ConnectorConfig,
  ConnectorRequestConfig,
  ConnectorResponse,
  HttpErrorCategory,
} from "./IConnector";
import { HttpErrorCategory as HttpErrorCat } from "./IConnector";
import { resolveAuthAdapter } from "./AuthAdapters";
import {
  ResilienceService,
  resilienceService,
  type RetryPolicy,
  type CircuitBreakerPolicy,
} from "./ResilienceService";

// ────────────────────────────────────────────────────────────────────────────
// 1. Constants
// ────────────────────────────────────────────────────────────────────────────

/** Absolute ceiling — no request can exceed this regardless of config */
const ABSOLUTE_MAX_TIMEOUT_MS = 120_000; // 2 minutes

/** Minimum timeout — anything lower is almost certainly a misconfiguration */
const ABSOLUTE_MIN_TIMEOUT_MS = 1_000;   // 1 second

/** Default User-Agent if none is provided */
const DEFAULT_USER_AGENT = "Zyoris-IntegrationEngine/1.0";

// ────────────────────────────────────────────────────────────────────────────
// 2. Classified HTTP Error
// ────────────────────────────────────────────────────────────────────────────

/**
 * A structured error that carries classification metadata so upstream
 * retry/circuit-breaker logic can make informed decisions without
 * re-parsing raw status codes.
 */
export class HttpExecutionError extends Error {
  public readonly category:     HttpErrorCategory;
  public readonly statusCode:   number | null;
  public readonly connectorId:  string;
  public readonly retryable:    boolean;
  public readonly retryAfterMs: number | null;

  constructor(params: {
    message:       string;
    category:      HttpErrorCategory;
    statusCode?:   number | null;
    connectorId:   string;
    retryable:     boolean;
    retryAfterMs?: number | null;
    cause?:        unknown;
  }) {
    super(params.message);
    this.name         = "HttpExecutionError";
    this.category     = params.category;
    this.statusCode   = params.statusCode ?? null;
    this.connectorId  = params.connectorId;
    this.retryable    = params.retryable;
    this.retryAfterMs = params.retryAfterMs ?? null;

    // Preserve the original error for debugging.
    // Using Object.defineProperty because ES2020 target doesn't declare Error.cause.
    if (params.cause) {
      Object.defineProperty(this, "cause", {
        value:      params.cause,
        writable:   false,
        enumerable: false,
      });
    }

    Object.setPrototypeOf(this, new.target.prototype);
    Error.captureStackTrace(this, this.constructor);
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Error Classifier (Pure Function)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Classify an Axios error into a structured `HttpExecutionError`.
 *
 * Classification rules:
 *   • 401 / 403         → AUTH_ERROR       (not retryable)
 *   • 429               → RATE_LIMITED     (retryable, with Retry-After)
 *   • 400-499 (other)   → CLIENT_ERROR    (not retryable)
 *   • 500-599           → SERVER_ERROR    (retryable)
 *   • ECONNABORTED      → TIMEOUT         (retryable)
 *   • ENOTFOUND, etc.   → NETWORK_ERROR   (retryable)
 *   • Everything else   → UNKNOWN         (not retryable)
 */
function classifyAxiosError(
  error: AxiosError,
  connectorId: string,
): HttpExecutionError {
  // ── Timeout (ECONNABORTED or Axios explicit timeout) ──────────────
  if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") {
    return new HttpExecutionError({
      message:     `Request to ${connectorId} timed out: ${error.message}`,
      category:    HttpErrorCat.TIMEOUT,
      connectorId,
      retryable:   true,
      cause:       error,
    });
  }

  // ── Network-level failure (DNS, TLS, socket) ──────────────────────
  if (!error.response) {
    return new HttpExecutionError({
      message:     `Network error connecting to ${connectorId}: ${error.message}`,
      category:    HttpErrorCat.NETWORK_ERROR,
      connectorId,
      retryable:   true,
      cause:       error,
    });
  }

  const status = error.response.status;
  const responseData = error.response.data;

  // ── 429 Rate Limited ──────────────────────────────────────────────
  if (status === 429) {
    const retryAfterHeader = error.response.headers?.["retry-after"];
    let retryAfterMs: number | null = null;

    if (retryAfterHeader) {
      const seconds = Number(retryAfterHeader);
      if (!Number.isNaN(seconds)) {
        retryAfterMs = seconds * 1000;
      }
    }

    return new HttpExecutionError({
      message:     `Rate limited by ${connectorId} (429). ${retryAfterMs ? `Retry after ${retryAfterMs}ms.` : "No Retry-After header."}`,
      category:    HttpErrorCat.RATE_LIMITED,
      statusCode:  429,
      connectorId,
      retryable:   true,
      retryAfterMs,
      cause:       error,
    });
  }

  // ── 401 / 403 Auth Errors ─────────────────────────────────────────
  if (status === 401 || status === 403) {
    return new HttpExecutionError({
      message:     `Authentication/authorization failure for ${connectorId} (${status}): ${summarizeResponseData(responseData)}`,
      category:    HttpErrorCat.AUTH_ERROR,
      statusCode:  status,
      connectorId,
      retryable:   false,
      cause:       error,
    });
  }

  // ── 4xx Client Errors (not 401/403/429) ───────────────────────────
  if (status >= 400 && status < 500) {
    return new HttpExecutionError({
      message:     `Client error from ${connectorId} (${status}): ${summarizeResponseData(responseData)}`,
      category:    HttpErrorCat.CLIENT_ERROR,
      statusCode:  status,
      connectorId,
      retryable:   false,
      cause:       error,
    });
  }

  // ── 5xx Server Errors ─────────────────────────────────────────────
  if (status >= 500) {
    return new HttpExecutionError({
      message:     `Server error from ${connectorId} (${status}): ${summarizeResponseData(responseData)}`,
      category:    HttpErrorCat.SERVER_ERROR,
      statusCode:  status,
      connectorId,
      retryable:   true,
      cause:       error,
    });
  }

  // ── Unclassified ──────────────────────────────────────────────────
  return new HttpExecutionError({
    message:     `Unexpected error from ${connectorId} (${status}): ${error.message}`,
    category:    HttpErrorCat.UNKNOWN,
    statusCode:  status,
    connectorId,
    retryable:   false,
    cause:       error,
  });
}

/**
 * Safely extract a short summary from the response body for error messages.
 * Avoids dumping entire HTML pages or massive JSON blobs into logs.
 */
function summarizeResponseData(data: unknown): string {
  if (data === null || data === undefined) return "(empty response)";
  if (typeof data === "string") return data.slice(0, 256);

  try {
    const serialized = JSON.stringify(data);
    return serialized.slice(0, 256);
  } catch {
    return "(unserializable response)";
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 4. Timeout Resolver
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the effective timeout for a request, clamped to safe bounds.
 *
 * Priority: per-request override → connector default → absolute max
 */
function resolveTimeout(
  connectorDefault: number,
  perRequestOverride?: number,
): number {
  const raw = perRequestOverride ?? connectorDefault;
  return Math.min(
    Math.max(raw, ABSOLUTE_MIN_TIMEOUT_MS),
    ABSOLUTE_MAX_TIMEOUT_MS,
  );
}

// ────────────────────────────────────────────────────────────────────────────
// 5. HttpExecutionService — The Central Execution Pipeline
// ────────────────────────────────────────────────────────────────────────────

export class HttpExecutionService {
  /** Injected resiliency layer for retry + circuit breaker logic */
  private readonly resilience: ResilienceService;

  constructor(resilience?: ResilienceService) {
    this.resilience = resilience ?? resilienceService;
  }

  /**
   * Execute an HTTP request through the authenticated connector pipeline.
   *
   * Pipeline stages:
   *   1. Resolve auth adapter from credential discriminant
   *   2. Inject auth into request config (immutable)
   *   3. Merge default headers + apply timeout ceiling
   *   4. Execute via Axios
   *   5. Normalize response into ConnectorResponse
   *   6. On failure: classify into HttpExecutionError
   *
   * @param connectorConfig - The connector's runtime configuration (with injected credentials)
   * @param request         - The transport-agnostic request descriptor
   * @returns A normalized ConnectorResponse envelope
   * @throws HttpExecutionError with classification metadata on failure
   */
  async execute<T = unknown>(
    connectorConfig: ConnectorConfig,
    request: ConnectorRequestConfig,
  ): Promise<ConnectorResponse<T>> {
    const { connectorId, credential, defaultTimeoutMs, defaultHeaders } = connectorConfig;

    // ── Stage 1: Resolve auth adapter ─────────────────────────────────
    const authAdapter = resolveAuthAdapter(credential);

    // ── Stage 2: Inject authentication (immutable) ────────────────────
    const authedRequest = await authAdapter.apply(request);

    // ── Stage 3: Build Axios config ───────────────────────────────────
    const effectiveTimeout = resolveTimeout(defaultTimeoutMs, authedRequest.timeoutMs);

    const axiosConfig: AxiosRequestConfig = {
      url:     authedRequest.url,
      method:  authedRequest.method,
      headers: {
        "User-Agent":   DEFAULT_USER_AGENT,
        "Content-Type": "application/json",
        Accept:         "application/json",
        // Connector-level defaults (can be overridden by per-request headers)
        ...defaultHeaders,
        // Per-request headers (including auth-injected ones) take highest priority
        ...authedRequest.headers,
      },
      params:  authedRequest.params,
      data:    authedRequest.body,
      timeout: effectiveTimeout,
      // Do NOT follow redirects automatically — connector should handle this explicitly
      maxRedirects: 0,
      // Accept all status codes — we classify errors ourselves
      validateStatus: () => true,
    };

    // ── Stage 4: Execute ──────────────────────────────────────────────
    const startTime = Date.now();
    let response: AxiosResponse<T>;

    logger.debug(
      {
        connectorId,
        method:  axiosConfig.method,
        url:     axiosConfig.url,
        timeout: effectiveTimeout,
        auth:    authAdapter.authType,
      },
      "Executing connector HTTP request",
    );

    try {
      response = await axios.request<T>(axiosConfig);
    } catch (error) {
      const durationMs = Date.now() - startTime;

      // Axios throws for network errors, timeouts, and when validateStatus is
      // not set. Since we set validateStatus: () => true, this catch block
      // only fires on true network/timeout failures.
      if (axios.isAxiosError(error)) {
        const classified = classifyAxiosError(error, connectorId);

        logger.error(
          {
            connectorId,
            category:   classified.category,
            statusCode: classified.statusCode,
            retryable:  classified.retryable,
            durationMs,
            url:        axiosConfig.url,
          },
          classified.message,
        );

        throw classified;
      }

      // Non-Axios error — something truly unexpected
      logger.error(
        { connectorId, err: error, durationMs },
        "Unexpected non-HTTP error during connector request",
      );

      throw new HttpExecutionError({
        message:     `Unexpected error during ${connectorId} request: ${error instanceof Error ? error.message : "Unknown"}`,
        category:    HttpErrorCat.UNKNOWN,
        connectorId,
        retryable:   false,
        cause:       error,
      });
    }

    const durationMs = Date.now() - startTime;

    // ── Stage 5: Handle error status codes ────────────────────────────
    // Since validateStatus: () => true, Axios won't throw on 4xx/5xx.
    // We check the status ourselves and throw a classified error.
    if (response.status >= 400) {
      const syntheticAxiosError = new AxiosError(
        `Request failed with status ${response.status}`,
        response.status >= 500 ? "ERR_BAD_RESPONSE" : "ERR_BAD_REQUEST",
        axiosConfig as any,
        undefined,
        response,
      );

      const classified = classifyAxiosError(syntheticAxiosError, connectorId);

      logger.warn(
        {
          connectorId,
          status:     response.status,
          category:   classified.category,
          retryable:  classified.retryable,
          durationMs,
          url:        axiosConfig.url,
        },
        `Connector request returned error status: ${response.status}`,
      );

      throw classified;
    }

    // ── Stage 6: Normalize successful response ────────────────────────
    const normalizedHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(response.headers)) {
      if (typeof value === "string") {
        normalizedHeaders[key] = value;
      } else if (Array.isArray(value)) {
        normalizedHeaders[key] = value.join(", ");
      }
    }

    logger.debug(
      {
        connectorId,
        status:   response.status,
        durationMs,
        url:      axiosConfig.url,
      },
      "Connector HTTP request completed successfully",
    );

    return {
      status:     response.status,
      statusText: response.statusText,
      headers:    normalizedHeaders,
      data:       response.data,
      durationMs,
    };
  }

  // ── Resilient Execution ───────────────────────────────────────────────

  /**
   * Execute an HTTP request with full resiliency wrapping:
   *   • Exponential backoff with jitter on retryable failures
   *   • 429 Retry-After header awareness
   *   • Per-connector circuit breaker (trips after consecutive failures)
   *
   * This method wraps `execute()` inside the ResilienceService retry loop.
   * The raw `execute()` method remains available for callers that want
   * unretried, single-shot execution.
   *
   * @param connectorConfig       - The connector's runtime configuration
   * @param request               - The transport-agnostic request descriptor
   * @param retryPolicy           - Optional partial overrides for retry behavior
   * @param circuitBreakerPolicy  - Optional partial overrides for circuit breaker
   * @returns A normalized ConnectorResponse envelope
   * @throws AppError with EXTERNAL_API_ERROR if all retries exhausted
   * @throws AppError with RATE_LIMIT_EXCEEDED if circuit breaker is OPEN
   */
  async executeWithResilience<T = unknown>(
    connectorConfig:      ConnectorConfig,
    request:              ConnectorRequestConfig,
    retryPolicy?:         Partial<RetryPolicy>,
    circuitBreakerPolicy?: Partial<CircuitBreakerPolicy>,
  ): Promise<ConnectorResponse<T>> {
    const { connectorId } = connectorConfig;

    logger.debug(
      {
        connectorId,
        method: request.method,
        url:    request.url,
      },
      `Executing resilient request for ${connectorId}`,
    );

    return this.resilience.executeWithRetry<ConnectorResponse<T>>(
      connectorId,
      () => this.execute<T>(connectorConfig, request),
      retryPolicy,
      circuitBreakerPolicy,
    );
  }

  // ── Circuit Breaker Diagnostics ───────────────────────────────────────

  /**
   * Expose the underlying ResilienceService for circuit breaker
   * diagnostics and admin overrides (e.g., manual reset).
   */
  getResilienceService(): ResilienceService {
    return this.resilience;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 6. Singleton Export
// ────────────────────────────────────────────────────────────────────────────

/**
 * Pre-instantiated singleton for convenience.
 * The class is also exported directly for DI / testing scenarios.
 */
export const httpExecutionService = new HttpExecutionService();
