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
  });

  describe("2. GET /api/integrations/connectors (Marketplace Feed)", () => {
    it("should return every supported connector whether connected or not", async () => {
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

      expect(jsonString).not.toContain("accessToken");
      expect(jsonString).not.toContain("refreshToken");
      expect(jsonString).not.toContain("encryptedKey");
      expect(jsonString).not.toContain("encryptedSecret");
      expect(jsonString).not.toContain("apiKey");
      expect(jsonString).not.toContain("apiSecret");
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

  describe("4. GET /api/integrations (Connected List)", () => {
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
  });

  describe("5. Connection Lifecycle & OAuth Actions", () => {
    it("should generate OAuth authorizationUrl for OAuth connectors", async () => {
      const result = await IntegrationConnectorService.initiateConnect(orgA, "HUBSPOT");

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
      });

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
      });

      expect(result.status).toBe("PAUSED");
      expect(result.isEnabled).toBe(false);
      expect(mockPrisma.integration.findFirst).toHaveBeenCalledWith({
        where: { id: "int_1", organizationId: orgA },
      });
    });

    it("should disconnect integration with organization scoping", async () => {
      mockPrisma.integration.findFirst.mockResolvedValue({
        id: "int_1",
        organizationId: orgA,
        name: "HubSpot",
      });

      mockPrisma.integration.delete.mockResolvedValue({ id: "int_1" });

      const result = await IntegrationConnectorService.disconnectIntegration(orgA, "int_1");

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
        IntegrationConnectorService.updateIntegration(orgA, "foreign_int_id", { isEnabled: false })
      ).rejects.toThrow(AppError);
    });
  });
});

