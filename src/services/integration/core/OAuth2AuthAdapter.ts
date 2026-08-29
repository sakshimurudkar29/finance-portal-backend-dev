// ────────────────────────────────────────────────────────────────────────────
// OAuth2AuthAdapter.ts — Auto-Refresh OAuth2 Authentication Adapter
// ────────────────────────────────────────────────────────────────────────────
//
// Phase 5, Day 4 (D4) — Token Rotation & State Persistence
//
// This adapter implements the IAuthAdapter interface for OAuth2 credentials
// with automatic, transparent access token refreshing. Before every request,
// it checks if the current access token is expired (or expiring within a
// configurable buffer window, default 60 seconds). If so, it performs an
// HTTP POST to the provider's token endpoint using the refresh token.
//
// Design invariants:
//   • CONCURRENCY SAFE: A mutex-style promise guard ensures only ONE refresh
//     is in-flight at a time — concurrent callers await the same promise.
//   • STATE PERSISTENCE: The `onTokenRefresh` callback is invoked after every
//     successful refresh so the caller can persist new tokens to the database.
//   • ZERO SECRET LOGGING: Access tokens, refresh tokens, and client secrets
//     are NEVER logged — only metadata (expiry times, success/failure).
//   • NON-BREAKING: Existing sync adapters are unaffected — this adapter's
//     `apply()` returns a Promise, which the widened IAuthAdapter allows.
// ────────────────────────────────────────────────────────────────────────────

import axios from "axios";
import { logger } from "../../../shared/logger";
import { AppError, ErrorCode } from "../../../shared/error";

import type { IAuthAdapter } from "./AuthAdapters";
import type { OAuth2Credential, ConnectorRequestConfig } from "./IConnector";
import { AuthType } from "./IConnector";

// ────────────────────────────────────────────────────────────────────────────
// 1. Types
// ────────────────────────────────────────────────────────────────────────────

/**
 * The token set returned after a successful OAuth2 refresh.
 * Passed to the `onTokenRefresh` callback so the caller can persist
 * the new tokens to their encrypted credential store.
 */
export interface OAuth2RefreshedTokens {
  /** The new access token */
  accessToken: string;
  /** The new refresh token (if the provider rotates refresh tokens) */
  refreshToken: string;
  /** ISO 8601 timestamp when the new access token expires */
  expiresAt: string;
}

/**
 * Optional configuration overrides for the OAuth2 adapter.
 */
export interface OAuth2AdapterOptions {
  /**
   * Buffer window in milliseconds before actual expiry to trigger a refresh.
   * Default: 60_000 (60 seconds).
   *
   * A token expiring at 10:05:00 with a 60s buffer will be refreshed at
   * 10:04:00 or later — preventing edge-case failures where the token
   * expires mid-flight.
   */
  expiryBufferMs?: number;

  /**
   * Custom Axios-compatible HTTP client for the token refresh POST.
   * Injected for testing — defaults to the real `axios` instance.
   */
  httpClient?: typeof axios;
}

/**
 * The raw shape of an OAuth2 token endpoint response.
 * Not all providers return `refresh_token` — some only rotate it
 * periodically, so we fall back to the existing one if absent.
 */
interface TokenEndpointResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number; // seconds
  token_type?: string;
  scope?: string;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. Constants
// ────────────────────────────────────────────────────────────────────────────

/** Default expiry buffer — refresh 60 seconds before actual expiry */
const DEFAULT_EXPIRY_BUFFER_MS = 60_000;

/** Timeout for token refresh HTTP requests */
const TOKEN_REFRESH_TIMEOUT_MS = 15_000;

// ────────────────────────────────────────────────────────────────────────────
// 3. OAuth2AuthAdapter — The Auto-Refresh Adapter
// ────────────────────────────────────────────────────────────────────────────

export class OAuth2AuthAdapter implements IAuthAdapter {
  public readonly authType = AuthType.OAUTH2;

  // ── Mutable internal state ─────────────────────────────────────────────
  /** Current access token — updated on refresh */
  private accessToken: string;
  /** Current refresh token — updated if the provider rotates it */
  private refreshToken: string;
  /** ISO 8601 expiry timestamp — updated on refresh */
  private expiresAt: string;

  // ── Immutable configuration ────────────────────────────────────────────
  private readonly tokenUrl: string;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly scopes: string | undefined;
  private readonly expiryBufferMs: number;
  private readonly httpClient: typeof axios;

  // ── State persistence callback ─────────────────────────────────────────
  private readonly onTokenRefresh: (
    newTokens: OAuth2RefreshedTokens,
  ) => Promise<void>;

  // ── Concurrency guard ──────────────────────────────────────────────────
  /**
   * When a refresh is in-flight, this holds the pending promise.
   * Concurrent callers await this instead of starting a second refresh.
   */
  private refreshInFlight: Promise<void> | null = null;

  constructor(
    credential: OAuth2Credential,
    onTokenRefresh: (newTokens: OAuth2RefreshedTokens) => Promise<void>,
    options?: OAuth2AdapterOptions,
  ) {
    // ── Hydrate mutable state from the initial credential ──────────────
    this.accessToken  = credential.accessToken;
    this.refreshToken = credential.refreshToken;
    this.expiresAt    = credential.expiresAt;

    // ── Hydrate immutable config ───────────────────────────────────────
    this.tokenUrl     = credential.tokenUrl;
    this.clientId     = credential.clientId;
    this.clientSecret = credential.clientSecret;
    this.scopes       = credential.scopes;

    // ── Callbacks & options ────────────────────────────────────────────
    this.onTokenRefresh = onTokenRefresh;
    this.expiryBufferMs = options?.expiryBufferMs ?? DEFAULT_EXPIRY_BUFFER_MS;
    this.httpClient     = options?.httpClient ?? axios;

    logger.info(
      {
        authType:       this.authType,
        tokenUrl:       this.tokenUrl,
        expiryBufferMs: this.expiryBufferMs,
        expiresAt:      this.expiresAt,
      },
      "OAuth2AuthAdapter initialized",
    );
  }

  // ────────────────────────────────────────────────────────────────────────
  // IAuthAdapter.apply — Async Token Injection with Auto-Refresh
  // ────────────────────────────────────────────────────────────────────────

  /**
   * Inject OAuth2 Bearer authentication into the request config.
   *
   * If the current access token is expired (or expires within the buffer
   * window), it is transparently refreshed before injection. The caller
   * never needs to know a refresh happened.
   *
   * @param config - The outbound request config (never mutated)
   * @returns A new config with the `Authorization: Bearer <token>` header
   */
  async apply(
    config: ConnectorRequestConfig,
  ): Promise<ConnectorRequestConfig> {
    // ── Check expiry and refresh if needed ──────────────────────────────
    if (this.isTokenExpiredOrExpiring()) {
      await this.ensureValidToken();
    }

    // ── Inject the (now-valid) access token ────────────────────────────
    return {
      ...config,
      headers: {
        ...config.headers,
        Authorization: `Bearer ${this.accessToken}`,
      },
    };
  }

  // ────────────────────────────────────────────────────────────────────────
  // Private — Expiry Check
  // ────────────────────────────────────────────────────────────────────────

  /**
   * Determine if the current access token is expired or will expire
   * within the configured buffer window.
   *
   * Using `Date.now()` for comparison — the `expiresAt` field is stored
   * as ISO 8601 which `new Date()` parses natively.
   */
  private isTokenExpiredOrExpiring(): boolean {
    const expiryMs   = new Date(this.expiresAt).getTime();
    const bufferMs   = this.expiryBufferMs;
    const thresholdMs = expiryMs - bufferMs;

    return Date.now() >= thresholdMs;
  }

  // ────────────────────────────────────────────────────────────────────────
  // Private — Mutex-Guarded Refresh
  // ────────────────────────────────────────────────────────────────────────

  /**
   * Ensure the access token is valid by refreshing if necessary.
   *
   * Uses a mutex-style promise guard: if a refresh is already in-flight
   * (from a concurrent caller), this method awaits the existing promise
   * instead of starting a second refresh. This prevents the "thundering
   * herd" problem where N concurrent requests all detect the same expired
   * token and fire N refresh calls simultaneously.
   */
  private async ensureValidToken(): Promise<void> {
    // ── If another caller is already refreshing, wait for it ───────────
    if (this.refreshInFlight) {
      logger.debug(
        { tokenUrl: this.tokenUrl },
        "OAuth2 refresh already in-flight — awaiting existing refresh",
      );
      await this.refreshInFlight;
      return;
    }

    // ── No in-flight refresh — start one and store the promise ─────────
    this.refreshInFlight = this.refreshAccessToken();

    try {
      await this.refreshInFlight;
    } finally {
      // ── Always clear the guard, even on failure ──────────────────────
      this.refreshInFlight = null;
    }
  }

  // ────────────────────────────────────────────────────────────────────────
  // Private — Token Refresh HTTP Request
  // ────────────────────────────────────────────────────────────────────────

  /**
   * Perform the actual HTTP POST to the provider's token endpoint.
   *
   * On success:
   *   1. Update internal state (accessToken, refreshToken, expiresAt)
   *   2. Invoke `onTokenRefresh` callback for DB persistence
   *   3. Log success metadata (no secrets)
   *
   * On failure:
   *   Throw an `AppError` with `INTEGRATION_AUTH_FAILED` — the refresh
   *   token may be revoked, expired, or the provider is unreachable.
   */
  private async refreshAccessToken(): Promise<void> {
    logger.info(
      {
        tokenUrl:  this.tokenUrl,
        expiresAt: this.expiresAt,
      },
      "OAuth2 token refresh started",
    );

    // ── Build the token refresh request body ───────────────────────────
    const params = new URLSearchParams({
      grant_type:    "refresh_token",
      client_id:     this.clientId,
      client_secret: this.clientSecret,
      refresh_token: this.refreshToken,
    });

    if (this.scopes) {
      params.set("scope", this.scopes);
    }

    try {
      const response = await this.httpClient.post<TokenEndpointResponse>(
        this.tokenUrl,
        params.toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept:         "application/json",
          },
          timeout: TOKEN_REFRESH_TIMEOUT_MS,
          // Do not follow redirects for token endpoints
          maxRedirects: 0,
        },
      );

      const data = response.data;

      // ── Validate the response shape ──────────────────────────────────
      if (!data.access_token || typeof data.expires_in !== "number") {
        throw new Error(
          `Invalid token endpoint response: missing access_token or expires_in`,
        );
      }

      // ── Compute new expiry timestamp ─────────────────────────────────
      const newExpiresAt = new Date(
        Date.now() + data.expires_in * 1000,
      ).toISOString();

      // ── Update internal mutable state ────────────────────────────────
      this.accessToken  = data.access_token;
      this.refreshToken = data.refresh_token ?? this.refreshToken; // Keep old if not rotated
      this.expiresAt    = newExpiresAt;

      // ── Build the callback payload ───────────────────────────────────
      const refreshedTokens: OAuth2RefreshedTokens = {
        accessToken:  this.accessToken,
        refreshToken: this.refreshToken,
        expiresAt:    this.expiresAt,
      };

      // ── Invoke the persistence callback ──────────────────────────────
      logger.debug(
        { tokenUrl: this.tokenUrl },
        "Invoking onTokenRefresh callback for state persistence",
      );

      await this.onTokenRefresh(refreshedTokens);

      // ── Log success (no secrets) ─────────────────────────────────────
      logger.info(
        {
          tokenUrl:      this.tokenUrl,
          newExpiresAt:  this.expiresAt,
          expiresInSec:  data.expires_in,
          tokenRotated:  data.refresh_token !== undefined && data.refresh_token !== null,
        },
        "OAuth2 token refresh successful",
      );
    } catch (error) {
      // ── Log failure ──────────────────────────────────────────────────
      const errorMessage =
        error instanceof Error ? error.message : "Unknown error";

      logger.error(
        {
          tokenUrl:     this.tokenUrl,
          errorMessage,
        },
        "OAuth2 token refresh failed",
      );

      // ── If it's already an AppError (e.g., callback failure), rethrow ─
      if (error instanceof AppError) {
        throw error;
      }

      // ── Wrap in a domain-specific AppError ───────────────────────────
      throw new AppError(
        ErrorCode.INTEGRATION_AUTH_FAILED,
        `OAuth2 token refresh failed for ${this.tokenUrl}: ${errorMessage}`,
        401,
        {
          tokenUrl: this.tokenUrl,
          cause:    errorMessage,
        },
      );
    }
  }
}
