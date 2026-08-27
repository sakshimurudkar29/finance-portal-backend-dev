// ────────────────────────────────────────────────────────────────────────────
// AuthAdapters.ts — Zero-Trust Authentication Header Injection
// ────────────────────────────────────────────────────────────────────────────
//
// Each adapter takes an immutable credential + mutable request config,
// and returns a NEW config with auth artifacts injected. No mutations.
//
// Architecture notes:
//   • Pure functions — no side effects, no I/O, no state
//   • The factory `resolveAuthAdapter` guarantees exhaustiveness via
//     the TypeScript `never` trick — add a new AuthType and the compiler
//     will refuse to build until you handle it here
//   • Secrets are never logged — adapters treat credential values as opaque
// ────────────────────────────────────────────────────────────────────────────

import type {
  Credential,
  ApiKeyCredential,
  BearerCredential,
  BasicCredential,
  OAuth2Credential,
  ConnectorRequestConfig,
} from "./IConnector";
import { AuthType } from "./IConnector";
import { AppError, ErrorCode } from "../../../shared/error";
import { OAuth2AuthAdapter } from "./OAuth2AuthAdapter";
import type { OAuth2RefreshedTokens, OAuth2AdapterOptions } from "./OAuth2AuthAdapter";

// ────────────────────────────────────────────────────────────────────────────
// 1. Auth Adapter Interface
// ────────────────────────────────────────────────────────────────────────────

/**
 * Contract for all authentication adapters.
 *
 * An adapter receives a request config and returns a NEW config with
 * the correct auth headers/params injected. The original config is
 * never mutated — this keeps the pipeline predictable and testable.
 */
export interface IAuthAdapter {
  /** Discriminant for logging and diagnostics */
  readonly authType: string;

  /**
   * Inject authentication artifacts into the request config.
   * Returns a shallow-cloned config with auth headers/params applied.
   *
   * May return a Promise for adapters that require async operations
   * (e.g., OAuth2 token refresh). Sync adapters return the config
   * directly — both are valid since `await syncValue` is a no-op.
   */
  apply(
    config: ConnectorRequestConfig,
  ): ConnectorRequestConfig | Promise<ConnectorRequestConfig>;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. API Key Adapter
// ────────────────────────────────────────────────────────────────────────────

/**
 * Injects an API key into either a request header or a query parameter,
 * depending on `credential.placement`.
 *
 * @example Header mode (default):
 *   X-Api-Key: sk-live-abc123
 *
 * @example Query mode:
 *   ?api_key=sk-live-abc123
 */
export class ApiKeyAuthAdapter implements IAuthAdapter {
  public readonly authType = AuthType.API_KEY;

  constructor(private readonly credential: ApiKeyCredential) {}

  apply(config: ConnectorRequestConfig): ConnectorRequestConfig {
    if (this.credential.placement === "query") {
      return {
        ...config,
        params: {
          ...config.params,
          [this.credential.keyName]: this.credential.keyValue,
        },
      };
    }

    // Default: header injection
    return {
      ...config,
      headers: {
        ...config.headers,
        [this.credential.keyName]: this.credential.keyValue,
      },
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Bearer Token Adapter
// ────────────────────────────────────────────────────────────────────────────

/**
 * Injects a standard `Authorization: Bearer <token>` header.
 *
 * Works for:
 *   • Static API tokens (e.g. OpenAI, Stripe)
 *   • OAuth2 access tokens (token refresh is handled externally)
 */
export class BearerAuthAdapter implements IAuthAdapter {
  public readonly authType = AuthType.BEARER;

  constructor(private readonly credential: BearerCredential) {}

  apply(config: ConnectorRequestConfig): ConnectorRequestConfig {
    return {
      ...config,
      headers: {
        ...config.headers,
        Authorization: `Bearer ${this.credential.token}`,
      },
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 4. Basic Auth Adapter
// ────────────────────────────────────────────────────────────────────────────

/**
 * Injects a standard `Authorization: Basic <base64(user:pass)>` header.
 *
 * The Base64 encoding uses Node's `Buffer` — no external dependency.
 */
export class BasicAuthAdapter implements IAuthAdapter {
  public readonly authType = AuthType.BASIC;

  constructor(private readonly credential: BasicCredential) {}

  apply(config: ConnectorRequestConfig): ConnectorRequestConfig {
    const encoded = Buffer.from(
      `${this.credential.username}:${this.credential.password}`,
    ).toString("base64");

    return {
      ...config,
      headers: {
        ...config.headers,
        Authorization: `Basic ${encoded}`,
      },
    };
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 5. No-Auth Adapter (Passthrough)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Identity adapter — returns the config unchanged.
 * Used for public APIs or when auth is handled at the network layer
 * (e.g. IP allowlisting, VPN).
 */
export class NoAuthAdapter implements IAuthAdapter {
  public readonly authType = AuthType.NONE;

  apply(config: ConnectorRequestConfig): ConnectorRequestConfig {
    return config;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 6. Factory — Compile-time Exhaustive Resolver
// ────────────────────────────────────────────────────────────────────────────

/**
 * Resolve the correct `IAuthAdapter` for a given credential.
 *
 * This uses the discriminated union on `credential.authType` to guarantee
 * compile-time exhaustiveness. If a new `AuthType` variant is added to
 * `IConnector.ts` without a matching case here, TypeScript will produce
 * a build error on the `never` assignment — making it impossible to
 * forget an adapter implementation.
 *
 * NOTE: OAuth2 credentials require additional constructor parameters
 * (`onTokenRefresh` callback). Use `resolveOAuth2AuthAdapter()` for
 * OAuth2, or pass the full set of parameters to this function.
 *
 * @param credential       - The validated credential (from encrypted store)
 * @param onTokenRefresh   - Required for OAuth2: callback to persist refreshed tokens
 * @param oauth2Options    - Optional OAuth2 adapter configuration overrides
 * @returns An `IAuthAdapter` ready to inject auth into request configs
 * @throws Compile-time error if a new AuthType is unhandled
 */
export function resolveAuthAdapter(
  credential: Credential,
  onTokenRefresh?: (newTokens: OAuth2RefreshedTokens) => Promise<void>,
  oauth2Options?: OAuth2AdapterOptions,
): IAuthAdapter {
  switch (credential.authType) {
    case AuthType.API_KEY:
      return new ApiKeyAuthAdapter(credential);

    case AuthType.BEARER:
      return new BearerAuthAdapter(credential);

    case AuthType.BASIC:
      return new BasicAuthAdapter(credential);

    case AuthType.OAUTH2: {
      if (!onTokenRefresh) {
        throw new AppError(
          ErrorCode.INTEGRATION_AUTH_FAILED,
          "OAuth2 credentials require an onTokenRefresh callback for token persistence",
          500,
          { authType: credential.authType },
        );
      }
      return new OAuth2AuthAdapter(credential, onTokenRefresh, oauth2Options);
    }

    case AuthType.NONE:
      return new NoAuthAdapter();

    default: {
      // Exhaustiveness guard — this line is unreachable if all cases are handled.
      // Adding a new AuthType without a case above will cause a compile error here.
      const _exhaustive: never = credential;
      throw new Error(
        `Unhandled auth type: ${(_exhaustive as Credential).authType}`,
      );
    }
  }
}
