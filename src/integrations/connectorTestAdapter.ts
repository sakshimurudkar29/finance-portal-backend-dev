import axios, { AxiosError } from "axios";
import { DecryptedCredentials } from "../services/credentialVault.service";
import {
  ConnectionTestErrorCategory as _Cat,
  ConnectionTestError,
  ConnectorTestRawResult,
} from "./connector.types";

// Re-export for consumers
export type { ConnectionTestError, ConnectorTestRawResult };


/** Default timeout for all connector test requests (milliseconds) */
const CONNECTOR_TEST_TIMEOUT_MS = 15_000;

/**
 * Map Axios / network errors to a structured ConnectionTestError.
 * This is the ONLY place that maps raw errors to safe public categories.
 */
export function classifyAxiosError(err: unknown): ConnectionTestError {
  if (axios.isAxiosError(err)) {
    const axiosErr = err as AxiosError;

    // Timeout
    if (axiosErr.code === "ECONNABORTED" || axiosErr.code === "ETIMEDOUT") {
      return {
        category: "TIMEOUT",
        code: "CONNECTION_TIMEOUT",
        message: "Connection timed out while reaching the provider",
        retryable: true,
        retryAfterSeconds: null,
      };
    }

    // Network / DNS / connection refused
    if (
      axiosErr.code === "ECONNREFUSED" ||
      axiosErr.code === "ENOTFOUND" ||
      axiosErr.code === "ENETUNREACH" ||
      axiosErr.code === "ECONNRESET" ||
      !axiosErr.response
    ) {
      return {
        category: "NETWORK",
        code: "CONNECTION_FAILED",
        message: "Unable to connect to the provider. Check network or provider status.",
        retryable: true,
        retryAfterSeconds: null,
      };
    }

    const status = axiosErr.response?.status;

    // Rate limit
    if (status === 429) {
      let retryAfterSeconds: number | null = null;
      const retryHeader = axiosErr.response?.headers?.["retry-after"];
      if (retryHeader) {
        const parsed = parseInt(String(retryHeader), 10);
        if (!isNaN(parsed) && parsed > 0) retryAfterSeconds = parsed;
      }
      return {
        category: "RATE_LIMIT",
        code: "RATE_LIMITED",
        message: "Provider rate limit exceeded. Retry after the specified interval.",
        retryable: true,
        retryAfterSeconds,
      };
    }

    // Authentication
    if (status === 401 || status === 403) {
      return {
        category: "AUTHENTICATION",
        code: "INVALID_CREDENTIALS",
        message:
          status === 403
            ? "Provider rejected credentials: insufficient permissions"
            : "Provider rejected credentials: authentication failed",
        retryable: false,
        retryAfterSeconds: null,
      };
    }

    // Treat 4xx (except 429) as configuration errors
    if (status !== undefined && status >= 400 && status < 500) {
      return {
        category: "CONFIGURATION",
        code: "INVALID_CONFIGURATION",
        message: "Provider returned a client error. Check integration configuration.",
        retryable: false,
        retryAfterSeconds: null,
      };
    }
  }

  // Catch-all: unknown/unexpected error
  return {
    category: "UNKNOWN",
    code: "UNEXPECTED_ERROR",
    message: "An unexpected error occurred during the connection test",
    retryable: false,
    retryAfterSeconds: null,
  };
}

/**
 * Execute a lightweight, read-only, non-destructive provider test.
 * Returns a ConnectorTestRawResult; never throws—errors are returned as part of the result.
 */
export async function runConnectorTest(
  provider: string,
  credentials: DecryptedCredentials,
  config: Record<string, unknown> = {}
): Promise<ConnectorTestRawResult> {
  const startMs = performance.now();

  try {
    switch (provider.toUpperCase()) {
      case "STRIPE":
        return await testStripe(credentials, startMs);
      case "RAZORPAY":
        return await testRazorpay(credentials, startMs);
      case "HUBSPOT":
        return await testHubspot(credentials, startMs);
      case "SALESFORCE":
        return await testSalesforce(credentials, config, startMs);
      case "ZOHO":
        return await testZoho(credentials, startMs);
      case "SLACK":
        return await testSlack(credentials, startMs);
      case "GOOGLE_WORKSPACE":
        return await testGoogleWorkspace(credentials, startMs);
      case "META_WHATSAPP":
        return await testMetaWhatsApp(credentials, config, startMs);
      case "CUSTOM_API":
        return await testCustomApi(credentials, config, startMs);
      case "CUSTOM_WEBHOOK":
        return testCustomWebhook(credentials, startMs);
      default:
        return {
          success: false,
          httpStatus: null,
          responseTimeMs: elapsed(startMs),
          recordCount: null,
          error: {
            category: "CONFIGURATION",
            code: "UNSUPPORTED_PROVIDER",
            message: `Provider '${provider}' does not support live connection testing`,
            retryable: false,
            retryAfterSeconds: null,
          },
        };
    }
  } catch (err: unknown) {
    // classifyAxiosError handles all Axios + network exceptions
    return {
      success: false,
      httpStatus: null,
      responseTimeMs: elapsed(startMs),
      recordCount: null,
      error: classifyAxiosError(err),
    };
  }
}

// ─── Provider-specific test implementations ───────────────────────────────────

async function testStripe(
  creds: DecryptedCredentials,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const apiKey = creds.apiKey;
  if (!apiKey) {
    return configError("STRIPE", startMs, "Stripe API key is missing");
  }

  const response = await axios.get("https://api.stripe.com/v1/balance", {
    headers: { Authorization: `Bearer ${apiKey}` },
    timeout: CONNECTOR_TEST_TIMEOUT_MS,
  });

  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: null, // balance endpoint doesn't return a list
    error: undefined,
  };
}

async function testRazorpay(
  creds: DecryptedCredentials,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const keyId = creds.apiKey;
  const keySecret = creds.customSecrets?.apiSecret ?? creds.clientSecret;
  if (!keyId || !keySecret) {
    return configError("RAZORPAY", startMs, "Razorpay Key ID and Key Secret are required");
  }

  const response = await axios.get("https://api.razorpay.com/v1/payments?count=1", {
    auth: { username: keyId, password: keySecret },
    timeout: CONNECTOR_TEST_TIMEOUT_MS,
  });

  const items: unknown[] = response.data?.items ?? [];
  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: items.length,
    error: undefined,
  };
}

async function testHubspot(
  creds: DecryptedCredentials,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const accessToken = creds.accessToken;
  if (!accessToken) {
    return configError("HUBSPOT", startMs, "HubSpot access token is missing");
  }

  const response = await axios.get(
    "https://api.hubapi.com/crm/v3/objects/contacts?limit=1",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: CONNECTOR_TEST_TIMEOUT_MS,
    }
  );

  const results: unknown[] = response.data?.results ?? [];
  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: response.data?.total ?? results.length,
    error: undefined,
  };
}

async function testSalesforce(
  creds: DecryptedCredentials,
  config: Record<string, unknown>,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const accessToken = creds.accessToken;
  const instanceUrl = (config.instanceUrl as string) || "https://login.salesforce.com";
  if (!accessToken) {
    return configError("SALESFORCE", startMs, "Salesforce access token is missing");
  }

  const response = await axios.get(`${instanceUrl}/services/data/`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: CONNECTOR_TEST_TIMEOUT_MS,
  });

  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: undefined,
  };
}

async function testZoho(
  creds: DecryptedCredentials,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const accessToken = creds.accessToken;
  if (!accessToken) {
    return configError("ZOHO", startMs, "Zoho access token is missing");
  }

  const response = await axios.get(
    "https://www.zohoapis.com/crm/v2/leads?per_page=1",
    {
      headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
      timeout: CONNECTOR_TEST_TIMEOUT_MS,
    }
  );

  const data: unknown[] = response.data?.data ?? [];
  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: data.length,
    error: undefined,
  };
}

async function testSlack(
  creds: DecryptedCredentials,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const accessToken = creds.accessToken;
  if (!accessToken) {
    return configError("SLACK", startMs, "Slack access token is missing");
  }

  const response = await axios.get("https://slack.com/api/auth.test", {
    headers: { Authorization: `Bearer ${accessToken}` },
    timeout: CONNECTOR_TEST_TIMEOUT_MS,
  });

  // Slack returns ok: false on auth errors, even with HTTP 200
  if (response.data?.ok === false) {
    const slackError: string = response.data?.error ?? "unknown_error";
    const isAuth = slackError === "invalid_auth" || slackError === "not_authed" || slackError === "token_revoked";
    return {
      success: false,
      httpStatus: response.status,
      responseTimeMs: elapsed(startMs),
      recordCount: null,
      error: {
        category: isAuth ? "AUTHENTICATION" : "UNKNOWN",
        code: isAuth ? "INVALID_CREDENTIALS" : "SLACK_ERROR",
        message: isAuth
          ? "Slack authentication failed: invalid or revoked token"
          : "Slack returned an error during connection test",
        retryable: false,
        retryAfterSeconds: null,
      },
    };
  }

  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: undefined,
  };
}

async function testGoogleWorkspace(
  creds: DecryptedCredentials,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const accessToken = creds.accessToken;
  if (!accessToken) {
    return configError("GOOGLE_WORKSPACE", startMs, "Google access token is missing");
  }

  const response = await axios.get(
    `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
    { timeout: CONNECTOR_TEST_TIMEOUT_MS }
  );

  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: undefined,
  };
}

async function testMetaWhatsApp(
  creds: DecryptedCredentials,
  config: Record<string, unknown>,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const accessToken = creds.apiKey ?? creds.accessToken;
  const phoneNumberId = config.phoneNumberId as string | undefined;
  if (!accessToken) {
    return configError("META_WHATSAPP", startMs, "WhatsApp access token is missing");
  }
  if (!phoneNumberId) {
    return configError("META_WHATSAPP", startMs, "WhatsApp Phone Number ID is missing from integration configuration");
  }

  const response = await axios.get(
    `https://graph.facebook.com/v18.0/${phoneNumberId}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: CONNECTOR_TEST_TIMEOUT_MS,
    }
  );

  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: undefined,
  };
}

async function testCustomApi(
  creds: DecryptedCredentials,
  config: Record<string, unknown>,
  startMs: number
): Promise<ConnectorTestRawResult> {
  const apiKey = creds.apiKey;
  const baseUrl = config.baseUrl as string | undefined;
  const authHeader = (config.authHeaderName as string) || "Authorization";

  if (!baseUrl) {
    return configError("CUSTOM_API", startMs, "Base URL is required for Custom API integration");
  }
  if (!apiKey) {
    return configError("CUSTOM_API", startMs, "API key is required for Custom API integration");
  }

  // Safely construct test URL — just try the base URL itself
  const testUrl = baseUrl.replace(/\/+$/, "");

  const response = await axios.get(testUrl, {
    headers: { [authHeader]: `Bearer ${apiKey}` },
    timeout: CONNECTOR_TEST_TIMEOUT_MS,
  });

  return {
    success: true,
    httpStatus: response.status,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: undefined,
  };
}

/** Custom Webhook: no outbound call — validate secret presence locally */
function testCustomWebhook(
  creds: DecryptedCredentials,
  startMs: number
): ConnectorTestRawResult {
  if (!creds.webhookSecret) {
    return {
      success: false,
      httpStatus: null,
      responseTimeMs: elapsed(startMs),
      recordCount: null,
      error: {
        category: "CONFIGURATION",
        code: "MISSING_WEBHOOK_SECRET",
        message: "Webhook secret is missing or not configured",
        retryable: false,
        retryAfterSeconds: null,
      },
    };
  }
  return {
    success: true,
    httpStatus: null,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: undefined,
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function elapsed(startMs: number): number {
  return Math.round(performance.now() - startMs);
}

function configError(
  provider: string,
  startMs: number,
  message: string
): ConnectorTestRawResult {
  return {
    success: false,
    httpStatus: null,
    responseTimeMs: elapsed(startMs),
    recordCount: null,
    error: {
      category: "CONFIGURATION",
      code: "INVALID_CONFIGURATION",
      message,
      retryable: false,
      retryAfterSeconds: null,
    },
  };
}
