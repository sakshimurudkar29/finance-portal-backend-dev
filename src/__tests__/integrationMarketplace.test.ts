jest.mock("../lib/prisma", () => ({
  prisma: {
    integration: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      upsert: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    integrationCredential: {
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    syncRun: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

import { prisma } from "../lib/prisma";
import { IntegrationAuthType, IntegrationProvider, IntegrationStatus } from "../types/integration";
import { CONNECTOR_CATALOG } from "../integrations/connectorCatalog";
import { IntegrationConnectorService } from "../services/integrationConnector.service";
import { AppError } from "../shared/error";

const mockPrisma = prisma as unknown as {
  integration: {
    findMany: jest.Mock;
    findFirst: jest.Mock;
    create: jest.Mock;
    upsert: jest.Mock;
    update: jest.Mock;
    delete: jest.Mock;
  };
  integrationCredential: {
    create: jest.Mock;
    findFirst: jest.Mock;
  };
  syncRun: {
    create: jest.Mock;
    findMany: jest.Mock;
  };
  $transaction: jest.Mock;
};

describe("Integration Marketplace API Layer", () => {
  const orgA = "org_aaaa_1111";
  const orgB = "org_bbbb_2222";

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("1. Catalog and Marketplace Categories", () => {
    it("should verify connector catalog defines all supported connectors", () => {
      expect(CONNECTOR_CATALOG.length).toBeGreaterThanOrEqual(10);
      const providers = CONNECTOR_CATALOG.map((c) => c.provider);

      expect(providers).toContain(IntegrationProvider.HUBSPOT);
      expect(providers).toContain(IntegrationProvider.SALESFORCE);
      expect(providers).toContain(IntegrationProvider.STRIPE);
      expect(providers).toContain(IntegrationProvider.RAZORPAY);
      expect(providers).toContain(IntegrationProvider.SLACK);
      expect(providers).toContain(IntegrationProvider.CUSTOM_WEBHOOK);
    });

    it("should correctly map connectors to frontend marketplace categories", () => {
      const hubspot = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.HUBSPOT);
      expect(hubspot?.category).toBe("CRM");

      const stripe = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.STRIPE);
      expect(stripe?.category).toBe("FINANCE");

      const razorpay = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.RAZORPAY);
      expect(razorpay?.category).toBe("FINANCE");

      const slack = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.SLACK);
      expect(slack?.category).toBe("COMMUNICATIONS");

      const webhook = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.CUSTOM_WEBHOOK);
      expect(webhook?.category).toBe("CUSTOM");
    });

    it("should provide dynamic configuration schema metadata for connectors", () => {
      const stripe = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.STRIPE);
      expect(stripe?.configFields).toBeDefined();
      const apiKeyField = stripe?.configFields?.find((f) => f.name === "apiKey");
      expect(apiKeyField).toBeDefined();
      expect(apiKeyField?.type).toBe("secret");
      expect(apiKeyField?.required).toBe(true);

      const customApi = CONNECTOR_CATALOG.find((c) => c.provider === IntegrationProvider.CUSTOM_API);
      const baseUrlField = customApi?.configFields?.find((f) => f.name === "baseUrl");
      expect(baseUrlField).toBeDefined();
      expect(baseUrlField?.type).toBe("url");
      expect(baseUrlField?.required).toBe(true);
    });
  });

  describe("2. GET /api/integrations/connectors (Marketplace Feed)", () => {
    it("should return every supported connector whether connected or not with config schema", async () => {
      // Mock Org A has only HubSpot connected
      mockPrisma.integration.findMany.mockResolvedValue([
        {
          id: "int_hubspot_1",
          organizationId: orgA,
          provider: "HUBSPOT",
          name: "HubSpot CRM",
          category: "CRM",
          status: "ACTIVE",
          enabled: true,
          lastSyncedAt: new Date("2026-08-24T10:00:00.000Z"),
        },
      ]);

      const result = await IntegrationConnectorService.getMarketplaceConnectors(orgA, "ADMIN");

      expect(result.connectors.length).toBe(CONNECTOR_CATALOG.length);

      // Connected connector
      const hubspot = result.connectors.find((c) => c.provider === "HUBSPOT");
      expect(hubspot).toBeDefined();
      expect(hubspot?.integration).not.toBeNull();
      expect(hubspot?.integration?.id).toBe("int_hubspot_1");
      expect(hubspot?.integration?.status).toBe(IntegrationStatus.ACTIVE);
      expect(hubspot?.integration?.isEnabled).toBe(true);
      expect(hubspot?.integration?.lastSyncedAt).toBe("2026-08-24T10:00:00.000Z");
      expect(hubspot?.configFields).toBeDefined();

      // Unconnected connector
      const slack = result.connectors.find((c) => c.provider === "SLACK");
      expect(slack).toBeDefined();
      expect(slack?.integration).toBeNull();
    });

    it("should return raw typed status enum without presentation formatting", async () => {
      mockPrisma.integration.findMany.mockResolvedValue([
        {
          id: "int_stripe_1",
          organizationId: orgA,
          provider: "STRIPE",
          name: "Stripe",
          category: "PAYMENT",
          status: "PENDING_AUTH",
          enabled: false,
          lastSyncedAt: null,
        },
      ]);

      const result = await IntegrationConnectorService.getMarketplaceConnectors(orgA, "ADMIN");
      const stripe = result.connectors.find((c) => c.provider === "STRIPE");

      expect(stripe?.integration?.status).toBe("PENDING_AUTH");
      expect(stripe?.integration?.status).not.toBe("yellow");
      expect(stripe?.integration?.status).not.toBe("Pending Authorization");
    });

    it("should compute dynamic permissions based on connection state and role", async () => {
      mockPrisma.integration.findMany.mockResolvedValue([
        {
          id: "int_hubspot_1",
          organizationId: orgA,
          provider: "HUBSPOT",
          name: "HubSpot CRM",
          category: "CRM",
          status: "ACTIVE",
          enabled: true,
          lastSyncedAt: new Date(),
        },
      ]);

      // Admin user
      const adminResult = await IntegrationConnectorService.getMarketplaceConnectors(orgA, "ADMIN");
      const connectedHubspot = adminResult.connectors.find((c) => c.provider === "HUBSPOT");
      expect(connectedHubspot?.permissions).toEqual({
        canConnect: false,
        canConfigure: true,
        canDisconnect: true,
      });

      const unconnectedSlack = adminResult.connectors.find((c) => c.provider === "SLACK");
      expect(unconnectedSlack?.permissions).toEqual({
        canConnect: true,
        canConfigure: false,
        canDisconnect: false,
      });

      // Non-privileged viewer role
      const viewerResult = await IntegrationConnectorService.getMarketplaceConnectors(orgA, "USER");
      const viewerHubspot = viewerResult.connectors.find((c) => c.provider === "HUBSPOT");
      expect(viewerHubspot?.permissions).toEqual({
        canConnect: false,
        canConfigure: false,
        canDisconnect: false,
      });
      const viewerSlack = viewerResult.connectors.find((c) => c.provider === "SLACK");
      expect(viewerSlack?.permissions).toEqual({
        canConnect: false,
        canConfigure: false,
        canDisconnect: false,
      });
    });

    it("should never expose credentials, secrets, tokens, or headers", async () => {
      mockPrisma.integration.findMany.mockResolvedValue([
        {
          id: "int_stripe_1",
          organizationId: orgA,
          provider: "STRIPE",
          name: "Stripe",
          category: "PAYMENT",
          status: "ACTIVE",
          enabled: true,
          lastSyncedAt: new Date(),
        },
      ]);

      const result = await IntegrationConnectorService.getMarketplaceConnectors(orgA, "ADMIN");
      const jsonString = JSON.stringify(result);

      expect(jsonString).not.toContain("encryptedApiKey");
      expect(jsonString).not.toContain("encryptedAccessToken");
      expect(jsonString).not.toContain("encryptedRefreshToken");
      expect(jsonString).not.toContain("clientSecret");
      const stripeConnector = result.connectors.find((c) => c.provider === "STRIPE");
      expect(stripeConnector?.integration).not.toHaveProperty("encryptedApiKey");
      expect(stripeConnector?.integration).not.toHaveProperty("apiKey");
      expect(stripeConnector?.integration).not.toHaveProperty("encryptedAccessToken");
    });
  });

  describe("3. Tenant Isolation & Scoping", () => {
    it("should strictly scope database queries to the authenticated organizationId", async () => {
      mockPrisma.integration.findMany.mockResolvedValue([]);

      await IntegrationConnectorService.getMarketplaceConnectors(orgA, "ADMIN");

      expect(mockPrisma.integration.findMany).toHaveBeenCalledWith({
        where: { organizationId: orgA },
        select: expect.objectContaining({
          id: true,
          provider: true,
          status: true,
        }),
      });

      // Verify Org B uses orgB
      await IntegrationConnectorService.getMarketplaceConnectors(orgB, "ADMIN");
      expect(mockPrisma.integration.findMany).toHaveBeenCalledWith({
        where: { organizationId: orgB },
        select: expect.objectContaining({
          id: true,
          provider: true,
          status: true,
        }),
      });
    });

    it("should throw error if organizationId context is missing", async () => {
      await expect(
        IntegrationConnectorService.getMarketplaceConnectors("", "ADMIN")
      ).rejects.toThrow();
    });
  });

  describe("4. GET /api/integrations (Connected List) and GET /api/integrations/:id", () => {
    it("should return only actual configured integrations for the organization", async () => {
      mockPrisma.integration.findMany.mockResolvedValue([
        {
          id: "int_1",
          provider: "HUBSPOT",
          name: "HubSpot CRM",
          category: "CRM",
          status: "ACTIVE",
          enabled: true,
          lastSyncedAt: new Date("2026-08-24T12:00:00.000Z"),
          createdAt: new Date("2026-08-20T00:00:00.000Z"),
          updatedAt: new Date("2026-08-24T12:00:00.000Z"),
        },
      ]);

      const result = await IntegrationConnectorService.getOrganizationIntegrations(orgA);

      expect(result.integrations).toHaveLength(1);
      expect(result.integrations[0]).toEqual({
        id: "int_1",
        provider: "HUBSPOT",
        name: "HubSpot CRM",
        category: "CRM",
        status: "ACTIVE",
        isEnabled: true,
        lastSyncedAt: "2026-08-24T12:00:00.000Z",
        createdAt: "2026-08-20T00:00:00.000Z",
        updatedAt: "2026-08-24T12:00:00.000Z",
      });
    });

    it("should return single integration detail by ID scoped to tenant", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        name: "HubSpot CRM",
        category: "CRM",
        status: "ACTIVE",
        description: "Production sync",
        config: { customField: "val" },
        enabled: true,
        errorCount: 0,
        errorMessage: null,
        lastSyncedAt: new Date("2026-08-24T12:00:00.000Z"),
        createdAt: new Date("2026-08-20T00:00:00.000Z"),
        updatedAt: new Date("2026-08-24T12:00:00.000Z"),
      });

      const detail = await IntegrationConnectorService.getIntegrationById(orgA, "int_1");
      expect(detail.id).toBe("int_1");
      expect(detail.provider).toBe("HUBSPOT");
      expect(detail.description).toBe("Production sync");
      expect(mockPrisma.integration.findFirst).toHaveBeenCalledWith({
        where: { id: "int_1", organizationId: orgA },
        select: expect.any(Object),
      });
    });

    it("should throw 404 when getting non-existent integration or wrong tenant", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue(null);

      await expect(
        IntegrationConnectorService.getIntegrationById(orgA, "non_existent")
      ).rejects.toThrow(AppError);
    });
  });

  describe("5. Connection Lifecycle & CRUD Actions", () => {
    it("should create direct API key integration via createIntegration", async () => {
      const mockIntRecord = {
        id: "int_custom_1",
        organizationId: orgA,
        provider: "CUSTOM_API",
        name: "Custom REST Integration",
        category: "CUSTOM",
        status: "ACTIVE",
        enabled: true,
        lastSyncedAt: null,
      };

      mockPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          integration: {
            upsert: jest.fn().mockResolvedValue(mockIntRecord),
          },
          integrationCredential: {
            create: jest.fn().mockResolvedValue({ id: "cred_custom" }),
          },
        };
        return callback(tx);
      });

      const result = await IntegrationConnectorService.createIntegration(orgA, {
        provider: IntegrationProvider.CUSTOM_API,
        name: "Custom REST Integration",
        apiKey: "bearer_token_123",
        baseUrl: "https://api.example.com",
      }, "ADMIN");

      expect(result.integration).toBeDefined();
      expect(result.integration?.id).toBe("int_custom_1");
      expect(result.integration?.status).toBe("ACTIVE");
    });

    it("should generate OAuth authorizationUrl for OAuth connectors", async () => {
      const result = await IntegrationConnectorService.initiateConnect(orgA, "HUBSPOT", {}, "ADMIN");

      expect(result.authorizationUrl).toBeDefined();
      expect(result.authorizationUrl).toContain("https://app.hubspot.com/oauth/authorize");
      expect(result.authorizationUrl).toContain("response_type=code");
      expect(result.authorizationUrl).toContain("state=");
    });

    it("should securely store credentials on direct API key connection without returning secrets", async () => {
      const mockIntRecord = {
        id: "int_stripe_1",
        organizationId: orgA,
        provider: "STRIPE",
        name: "Stripe Integration",
        category: "PAYMENT",
        status: "ACTIVE",
        enabled: true,
        lastSyncedAt: null,
      };

      mockPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          integration: {
            upsert: jest.fn().mockResolvedValue(mockIntRecord),
          },
          integrationCredential: {
            create: jest.fn().mockResolvedValue({ id: "cred_1" }),
          },
        };
        return callback(tx);
      });

      const result = await IntegrationConnectorService.initiateConnect(orgA, "STRIPE", {
        apiKey: "sk_test_1234567890",
      }, "ADMIN");

      expect(result.integration).toBeDefined();
      expect(result.integration?.id).toBe("int_stripe_1");
      expect(result.integration?.status).toBe("ACTIVE");
      expect(JSON.stringify(result)).not.toContain("sk_test_1234567890");
    });

    it("should update integration with organization scoping", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        name: "Old Name",
        enabled: true,
        status: "ACTIVE",
      });

      mockPrisma.integration.update.mockResolvedValue({
        id: "int_1",
        status: "PAUSED",
        enabled: false,
        lastSyncedAt: null,
      });

      const result = await IntegrationConnectorService.updateIntegration(orgA, "int_1", {
        isEnabled: false,
        status: IntegrationStatus.PAUSED,
      }, "ADMIN");

      expect(result.status).toBe("PAUSED");
      expect(result.isEnabled).toBe(false);
      expect(mockPrisma.integration.findFirst).toHaveBeenCalledWith({
        where: { id: "int_1", organizationId: orgA },
      });
    });

    it("should reject update with invalid status string", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        status: "ACTIVE",
        enabled: true,
      });

      await expect(
        IntegrationConnectorService.updateIntegration(orgA, "int_1", {
          status: "INVALID_STATUS_VALUE" as any,
        }, "ADMIN")
      ).rejects.toThrow("Invalid integration status");
    });

    it("should pause and resume integration cleanly", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integration.update.mockResolvedValue({
        id: "int_1",
        status: "PAUSED",
        enabled: false,
        lastSyncedAt: null,
      });

      const paused = await IntegrationConnectorService.pauseIntegration(orgA, "int_1", "ADMIN");
      expect(paused.status).toBe("PAUSED");
      expect(paused.isEnabled).toBe(false);

      mockPrisma.integration.update.mockResolvedValue({
        id: "int_1",
        status: "ACTIVE",
        enabled: true,
        lastSyncedAt: null,
      });

      const resumed = await IntegrationConnectorService.resumeIntegration(orgA, "int_1", "ADMIN");
      expect(resumed.status).toBe("ACTIVE");
      expect(resumed.isEnabled).toBe(true);
    });

    it("should reconnect integration and reset error states", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_stripe_1",
        organizationId: orgA,
        provider: "STRIPE",
        status: "ERROR",
        enabled: false,
      });

      mockPrisma.$transaction.mockImplementation(async (callback: any) => {
        const tx = {
          integration: {
            update: jest.fn().mockResolvedValue({
              id: "int_stripe_1",
              status: "ACTIVE",
              enabled: true,
              lastSyncedAt: null,
            }),
          },
          integrationCredential: {
            create: jest.fn().mockResolvedValue({ id: "cred_new" }),
          },
        };
        return callback(tx);
      });

      const reconnected = await IntegrationConnectorService.reconnectIntegration(
        orgA,
        "int_stripe_1",
        { apiKey: "sk_live_new_key" },
        "ADMIN"
      );

      expect(reconnected.integration?.status).toBe("ACTIVE");
      expect(reconnected.integration?.isEnabled).toBe(true);
      expect(reconnected.message).toContain("reconnected");
    });

    it("should trigger manual sync run and record SyncRun", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.syncRun.create.mockResolvedValue({
        id: "sync_run_101",
        organizationId: orgA,
        integrationId: "int_1",
        status: "SUCCESS",
        startedAt: new Date("2026-08-25T10:00:00.000Z"),
      });

      mockPrisma.integration.update.mockResolvedValue({ id: "int_1" });

      const syncResult = await IntegrationConnectorService.syncIntegration(orgA, "int_1", "ADMIN");

      expect(syncResult.syncRunId).toBe("sync_run_101");
      expect(syncResult.integrationId).toBe("int_1");
      expect(syncResult.status).toBe("SUCCESS");
      expect(mockPrisma.syncRun.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: orgA,
          integrationId: "int_1",
          trigger: "MANUAL",
          status: "SUCCESS",
        }),
      });
    });

    it("should disconnect integration with organization scoping", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        name: "HubSpot",
      });

      mockPrisma.integration.delete.mockResolvedValue({ id: "int_1" });

      const result = await IntegrationConnectorService.disconnectIntegration(orgA, "int_1", "ADMIN");

      expect(result.success).toBe(true);
      expect(mockPrisma.integration.findFirst).toHaveBeenCalledWith({
        where: { id: "int_1", organizationId: orgA },
      });
      expect(mockPrisma.integration.delete).toHaveBeenCalledWith({
        where: { id: "int_1" },
      });
    });

    it("should reject modifying an integration belonging to another organization", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue(null);

      await expect(
        IntegrationConnectorService.updateIntegration(orgA, "foreign_int_id", { isEnabled: false }, "ADMIN")
      ).rejects.toThrow(AppError);
    });
  });

  describe("6. Schema Discovery API: GET /api/integrations/:id/schema", () => {
    it("should return typed entity and field schema for connected HubSpot integration", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_hubspot_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        name: "HubSpot CRM",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integrationCredential.findFirst.mockResolvedValue({
        id: "cred_1",
        integrationId: "int_hubspot_1",
        organizationId: orgA,
        isActive: true,
      });

      const schema = await IntegrationConnectorService.getIntegrationSchema(orgA, "int_hubspot_1", "ADMIN");

      expect(schema.integrationId).toBe("int_hubspot_1");
      expect(schema.provider).toBe("HUBSPOT");
      expect(schema.entities.length).toBeGreaterThan(0);

      const contactEntity = schema.entities.find((e) => e.name === "Contact");
      expect(contactEntity).toBeDefined();
      expect(contactEntity?.fields).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "email", dataType: "string", isRequired: true }),
          expect.objectContaining({ name: "firstname", dataType: "string" }),
        ])
      );
    });

    it("should throw 404 if integration is not found or belongs to another organization", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue(null);

      await expect(
        IntegrationConnectorService.getIntegrationSchema(orgA, "int_foreign", "ADMIN")
      ).rejects.toThrow(AppError);
    });

    it("should throw 400 if integration credentials are missing or inactive", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_hubspot_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integrationCredential.findFirst.mockResolvedValue(null);

      await expect(
        IntegrationConnectorService.getIntegrationSchema(orgA, "int_hubspot_1", "ADMIN")
      ).rejects.toThrow("Integration credentials are missing, inactive, or revoked");
    });

    it("should throw 400 if integration is in ERROR status", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_hubspot_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        status: "ERROR",
        enabled: false,
      });

      await expect(
        IntegrationConnectorService.getIntegrationSchema(orgA, "int_hubspot_1", "ADMIN")
      ).rejects.toThrow("Cannot discover schema");
    });
  });

  describe("7. Connection Test API: POST /api/integrations/:id/test", () => {
    it("should return healthy connection test result for active OAuth integration", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_hubspot_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integrationCredential.findFirst.mockResolvedValue({
        id: "cred_1",
        integrationId: "int_hubspot_1",
        organizationId: orgA,
        authType: "OAUTH2",
        encryptedAccessToken: "enc_token",
        tokenExpiresAt: new Date(Date.now() + 3600 * 1000),
        isActive: true,
      });

      const testResult = await IntegrationConnectorService.testIntegrationConnection(
        orgA,
        "int_hubspot_1",
        "ADMIN"
      );

      expect(testResult.healthy).toBe(true);
      expect(testResult.status).toBe("connected");
      expect(testResult.message).toContain("healthy");
    });

    it("should return error test result if OAuth token is expired and no refresh token", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_hubspot_1",
        organizationId: orgA,
        provider: "HUBSPOT",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integrationCredential.findFirst.mockResolvedValue({
        id: "cred_1",
        integrationId: "int_hubspot_1",
        organizationId: orgA,
        authType: "OAUTH2",
        encryptedAccessToken: "enc_token",
        encryptedRefreshToken: null,
        tokenExpiresAt: new Date(Date.now() - 3600 * 1000), // Expired
        isActive: true,
      });

      const testResult = await IntegrationConnectorService.testIntegrationConnection(
        orgA,
        "int_hubspot_1",
        "ADMIN"
      );

      expect(testResult.healthy).toBe(false);
      expect(testResult.status).toBe("error");
      expect(testResult.message).toContain("expired");
    });

    it("should return error test result if credentials are missing", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_stripe_1",
        organizationId: orgA,
        provider: "STRIPE",
        status: "ACTIVE",
        enabled: true,
      });

      mockPrisma.integrationCredential.findFirst.mockResolvedValue(null);

      const testResult = await IntegrationConnectorService.testIntegrationConnection(
        orgA,
        "int_stripe_1",
        "ADMIN"
      );

      expect(testResult.healthy).toBe(false);
      expect(testResult.status).toBe("error");
      expect(testResult.message).toContain("missing");
    });

    it("should reject connection test for non-privileged user (403)", async () => {
      await expect(
        IntegrationConnectorService.testIntegrationConnection(orgA, "int_hubspot_1", "USER")
      ).rejects.toThrow("You do not have permission to configure integrations");
    });
  });

  describe("8. RBAC and Permissions", () => {
    it("should allow view actions for non-privileged tenant users", async () => {
      mockPrisma.integration.findMany.mockResolvedValue([]);
      await expect(
        IntegrationConnectorService.getMarketplaceConnectors(orgA, "USER")
      ).resolves.toBeDefined();

      await expect(
        IntegrationConnectorService.getOrganizationIntegrations(orgA, "USER")
      ).resolves.toBeDefined();
    });

    it("should reject connect initiation for non-privileged user", async () => {
      await expect(
        IntegrationConnectorService.initiateConnect(orgA, "STRIPE", { apiKey: "key" }, "USER")
      ).rejects.toThrow("You do not have permission to configure integrations");
    });

    it("should reject update for non-privileged user", async () => {
      await expect(
        IntegrationConnectorService.updateIntegration(orgA, "int_1", { isEnabled: true }, "USER")
      ).rejects.toThrow("You do not have permission to configure integrations");
    });

    it("should reject disconnect for non-privileged user", async () => {
      await expect(
        IntegrationConnectorService.disconnectIntegration(orgA, "int_1", "USER")
      ).rejects.toThrow("You do not have permission to delete integrations");
    });

    it("should reject sync for non-privileged user", async () => {
      await expect(
        IntegrationConnectorService.syncIntegration(orgA, "int_1", "USER")
      ).rejects.toThrow("You do not have permission to sync integrations");
    });
  });
});
