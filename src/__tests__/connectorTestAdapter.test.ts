import axios, { AxiosError } from "axios";
import {
  runConnectorTest,
  classifyAxiosError,
} from "../integrations/connectorTestAdapter";
import { DecryptedCredentials } from "../services/credentialVault.service";
import { IntegrationAuthType } from "../types/integration";

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("ConnectorTestAdapter Layer", () => {
  const sampleSecretKey = "sk_live_test_123456789_stripe_secret";
  const sampleBearerToken = "test_bearer_token_abcdef_987654";
  const samplePassword = "test_password_super_secret_xyz";

  beforeEach(() => {
    jest.clearAllMocks();
    mockedAxios.isAxiosError.mockImplementation((err: any) => Boolean(err?.isAxiosError));
  });

  describe("1. Error Classification (classifyAxiosError)", () => {
    it("should classify timeout error as TIMEOUT with retryable=true", () => {
      const timeoutErr = {
        isAxiosError: true,
        code: "ECONNABORTED",
        message: "timeout of 15000ms exceeded",
      } as unknown as AxiosError;

      const result = classifyAxiosError(timeoutErr);
      expect(result.category).toBe("TIMEOUT");
      expect(result.code).toBe("CONNECTION_TIMEOUT");
      expect(result.retryable).toBe(true);
      expect(result.retryAfterSeconds).toBeNull();
    });

    it("should classify network connection refused error as NETWORK with retryable=true", () => {
      const networkErr = {
        isAxiosError: true,
        code: "ECONNREFUSED",
        message: "connect ECONNREFUSED 127.0.0.1:443",
      } as unknown as AxiosError;

      const result = classifyAxiosError(networkErr);
      expect(result.category).toBe("NETWORK");
      expect(result.code).toBe("CONNECTION_FAILED");
      expect(result.retryable).toBe(true);
    });

    it("should classify DNS lookup failure (ENOTFOUND) as NETWORK", () => {
      const dnsErr = {
        isAxiosError: true,
        code: "ENOTFOUND",
        message: "getaddrinfo ENOTFOUND api.stripe.com",
      } as unknown as AxiosError;

      const result = classifyAxiosError(dnsErr);
      expect(result.category).toBe("NETWORK");
      expect(result.code).toBe("CONNECTION_FAILED");
      expect(result.retryable).toBe(true);
    });

    it("should classify HTTP 401 as AUTHENTICATION with retryable=false", () => {
      const authErr = {
        isAxiosError: true,
        response: {
          status: 401,
          data: { error: "Invalid API Key provided" },
          headers: {},
        },
      } as unknown as AxiosError;

      const result = classifyAxiosError(authErr);
      expect(result.category).toBe("AUTHENTICATION");
      expect(result.code).toBe("INVALID_CREDENTIALS");
      expect(result.retryable).toBe(false);
    });

    it("should classify HTTP 403 as AUTHENTICATION with retryable=false", () => {
      const forbiddenErr = {
        isAxiosError: true,
        response: {
          status: 403,
          data: { error: "Forbidden" },
          headers: {},
        },
      } as unknown as AxiosError;

      const result = classifyAxiosError(forbiddenErr);
      expect(result.category).toBe("AUTHENTICATION");
      expect(result.code).toBe("INVALID_CREDENTIALS");
      expect(result.retryable).toBe(false);
    });

    it("should classify HTTP 429 as RATE_LIMIT and parse Retry-After header", () => {
      const rateLimitErr = {
        isAxiosError: true,
        response: {
          status: 429,
          data: { error: "Too Many Requests" },
          headers: { "retry-after": "45" },
        },
      } as unknown as AxiosError;

      const result = classifyAxiosError(rateLimitErr);
      expect(result.category).toBe("RATE_LIMIT");
      expect(result.code).toBe("RATE_LIMITED");
      expect(result.retryable).toBe(true);
      expect(result.retryAfterSeconds).toBe(45);
    });

    it("should classify generic client errors (400) as CONFIGURATION", () => {
      const badReqErr = {
        isAxiosError: true,
        response: {
          status: 400,
          data: { error: "Bad Request" },
          headers: {},
        },
      } as unknown as AxiosError;

      const result = classifyAxiosError(badReqErr);
      expect(result.category).toBe("CONFIGURATION");
      expect(result.code).toBe("INVALID_CONFIGURATION");
      expect(result.retryable).toBe(false);
    });

    it("should classify unexpected non-axios exceptions as UNKNOWN", () => {
      const unexpectedErr = new Error("Something completely unforeseen happened");
      const result = classifyAxiosError(unexpectedErr);
      expect(result.category).toBe("UNKNOWN");
      expect(result.code).toBe("UNEXPECTED_ERROR");
      expect(result.retryable).toBe(false);
    });
  });

  describe("2. Live Connector Tests per Provider", () => {
    describe("Stripe Connector Test", () => {
      it("should execute Stripe balance check successfully and return httpStatus and responseTime", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { object: "balance", available: [{ amount: 1000, currency: "usd" }] },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_stripe_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.API_KEY,
          apiKey: sampleSecretKey,
        };

        const result = await runConnectorTest("STRIPE", creds);

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
        expect(typeof result.responseTimeMs).toBe("number");
        expect(result.responseTimeMs).toBeGreaterThanOrEqual(0);
        expect(result.recordCount).toBeNull();
        expect(mockedAxios.get).toHaveBeenCalledWith(
          "https://api.stripe.com/v1/balance",
          expect.objectContaining({
            headers: { Authorization: `Bearer ${sampleSecretKey}` },
          })
        );
      });

      it("should return CONFIGURATION error if Stripe apiKey is missing", async () => {
        const creds: DecryptedCredentials = {
          integrationId: "int_stripe_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.API_KEY,
        };

        const result = await runConnectorTest("STRIPE", creds);

        expect(result.success).toBe(false);
        expect(result.error?.category).toBe("CONFIGURATION");
        expect(result.error?.message).toContain("Stripe API key is missing");
      });
    });

    describe("Razorpay Connector Test", () => {
      it("should test Razorpay payments with basic auth and capture recordCount", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { entity: "collection", count: 1, items: [{ id: "pay_123" }] },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_razorpay_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.API_KEY,
          apiKey: "rzp_test_keyid",
          clientSecret: "rzp_secret_key",
        };

        const result = await runConnectorTest("RAZORPAY", creds);

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
        expect(result.recordCount).toBe(1);
        expect(mockedAxios.get).toHaveBeenCalledWith(
          "https://api.razorpay.com/v1/payments?count=1",
          expect.objectContaining({
            auth: { username: "rzp_test_keyid", password: "rzp_secret_key" },
          })
        );
      });
    });

    describe("HubSpot Connector Test", () => {
      it("should test HubSpot contacts endpoint with Bearer auth and detect recordCount", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { total: 42, results: [{ id: "1" }] },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_hubspot_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.OAUTH2,
          accessToken: sampleBearerToken,
        };

        const result = await runConnectorTest("HUBSPOT", creds);

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
        expect(result.recordCount).toBe(42);
      });
    });

    describe("Salesforce Connector Test", () => {
      it("should test Salesforce endpoint with instanceUrl from config", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { v58_0: "/services/data/v58.0" },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_sf_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.OAUTH2,
          accessToken: sampleBearerToken,
        };

        const result = await runConnectorTest("SALESFORCE", creds, {
          instanceUrl: "https://my-company.salesforce.com",
        });

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
        expect(mockedAxios.get).toHaveBeenCalledWith(
          "https://my-company.salesforce.com/services/data/",
          expect.anything()
        );
      });
    });

    describe("Zoho Connector Test", () => {
      it("should test Zoho CRM leads endpoint with Zoho-oauthtoken header", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { data: [{ id: "zoho_lead_1" }] },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_zoho_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.OAUTH2,
          accessToken: sampleBearerToken,
        };

        const result = await runConnectorTest("ZOHO", creds);

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
        expect(result.recordCount).toBe(1);
      });
    });

    describe("Slack Connector Test", () => {
      it("should test Slack auth.test endpoint and verify ok=true", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { ok: true, url: "https://myteam.slack.com/", user: "bot" },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_slack_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.OAUTH2,
          accessToken: sampleBearerToken,
        };

        const result = await runConnectorTest("SLACK", creds);

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
      });

      it("should handle Slack ok=false auth failure safely", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { ok: false, error: "invalid_auth" },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_slack_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.OAUTH2,
          accessToken: sampleBearerToken,
        };

        const result = await runConnectorTest("SLACK", creds);

        expect(result.success).toBe(false);
        expect(result.error?.category).toBe("AUTHENTICATION");
        expect(result.error?.code).toBe("INVALID_CREDENTIALS");
      });
    });

    describe("Google Workspace Connector Test", () => {
      it("should test Google OAuth tokeninfo endpoint", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { issued_to: "client_id", audience: "client_id", scope: "https://www.googleapis.com/auth/gmail" },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_gw_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.OAUTH2,
          accessToken: sampleBearerToken,
        };

        const result = await runConnectorTest("GOOGLE_WORKSPACE", creds);

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
      });
    });

    describe("Custom API Connector Test", () => {
      it("should test custom REST API endpoint with configured baseUrl", async () => {
        mockedAxios.get.mockResolvedValueOnce({
          status: 200,
          data: { ping: "pong" },
        });

        const creds: DecryptedCredentials = {
          integrationId: "int_custom_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.API_KEY,
          apiKey: "custom_key_123",
        };

        const result = await runConnectorTest("CUSTOM_API", creds, {
          baseUrl: "https://api.mycompany.com/v1",
        });

        expect(result.success).toBe(true);
        expect(result.httpStatus).toBe(200);
      });

      it("should reject Custom API if baseUrl is missing", async () => {
        const creds: DecryptedCredentials = {
          integrationId: "int_custom_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.API_KEY,
          apiKey: "custom_key_123",
        };

        const result = await runConnectorTest("CUSTOM_API", creds, {});

        expect(result.success).toBe(false);
        expect(result.error?.category).toBe("CONFIGURATION");
      });
    });

    describe("Custom Webhook Connector Test", () => {
      it("should validate webhook secret locally without external HTTP call", async () => {
        const creds: DecryptedCredentials = {
          integrationId: "int_wh_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.WEBHOOK_SECRET,
          webhookSecret: "whsec_valid_secret_key",
        };

        const result = await runConnectorTest("CUSTOM_WEBHOOK", creds);

        expect(result.success).toBe(true);
        expect(mockedAxios.get).not.toHaveBeenCalled();
      });

      it("should return CONFIGURATION error if webhook secret is missing", async () => {
        const creds: DecryptedCredentials = {
          integrationId: "int_wh_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.WEBHOOK_SECRET,
        };

        const result = await runConnectorTest("CUSTOM_WEBHOOK", creds);

        expect(result.success).toBe(false);
        expect(result.error?.category).toBe("CONFIGURATION");
      });
    });

    describe("Unsupported Provider", () => {
      it("should return CONFIGURATION error with UNSUPPORTED_PROVIDER code for unknown provider", async () => {
        const creds: DecryptedCredentials = {
          integrationId: "int_unknown_1",
          organizationId: "org_1",
          authType: IntegrationAuthType.API_KEY,
        };

        const result = await runConnectorTest("UNKNOWN_PROVIDER_XYZ", creds);

        expect(result.success).toBe(false);
        expect(result.error?.category).toBe("CONFIGURATION");
        expect(result.error?.code).toBe("UNSUPPORTED_PROVIDER");
      });
    });
  });
});

