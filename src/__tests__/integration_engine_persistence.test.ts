import fs from "fs";
import path from "path";
import {
  IntegrationProvider,
  IntegrationCategory,
  IntegrationStatus,
  IntegrationAuthType,
  SyncDirection,
  SyncTrigger,
  SyncStatus,
  WebhookEventStatus,
} from "../types/integration";

// Mock Prisma for offline unit test execution
const mockPrisma = {
  organization: {
    upsert: jest.fn(),
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    delete: jest.fn(),
  },
  integration: {
    upsert: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
  },
  integrationCredential: {
    findFirst: jest.fn(),
    create: jest.fn(),
  },
  integrationMapping: {
    upsert: jest.fn(),
    findMany: jest.fn(),
  },
  syncCursor: {
    upsert: jest.fn(),
  },
  syncRun: {
    create: jest.fn(),
    findMany: jest.fn(),
  },
  syncError: {
    createMany: jest.fn(),
  },
  webhookEvent: {
    upsert: jest.fn(),
    findMany: jest.fn(),
  },
  $disconnect: jest.fn(),
};

jest.mock("../lib/prisma", () => ({
  prisma: mockPrisma,
}));

import { seedIntegrationEngine } from "../scripts/seedIntegrationEngine";

// Load schema once for structural assertions (plain text, no Prisma runtime)
const schemaPath = path.resolve(__dirname, "../../prisma/schema.prisma");
const schemaText = fs.readFileSync(schemaPath, "utf-8");

describe("Integration Engine Persistence Layer", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Enums and Type Definitions", () => {
    it("should correctly export all Integration Engine status and category enums", () => {
      // IntegrationProvider
      expect(IntegrationProvider.HUBSPOT).toBe("HUBSPOT");
      expect(IntegrationProvider.STRIPE).toBe("STRIPE");
      expect(IntegrationProvider.SALESFORCE).toBe("SALESFORCE");
      expect(IntegrationProvider.RAZORPAY).toBe("RAZORPAY");
      expect(IntegrationProvider.CUSTOM_WEBHOOK).toBe("CUSTOM_WEBHOOK");

      // IntegrationCategory
      expect(IntegrationCategory.CRM).toBe("CRM");
      expect(IntegrationCategory.PAYMENT).toBe("PAYMENT");
      expect(IntegrationCategory.MARKETING).toBe("MARKETING");
      expect(IntegrationCategory.COMMUNICATION).toBe("COMMUNICATION");
      expect(IntegrationCategory.CUSTOM).toBe("CUSTOM");

      // IntegrationStatus
      expect(IntegrationStatus.ACTIVE).toBe("ACTIVE");
      expect(IntegrationStatus.INACTIVE).toBe("INACTIVE");
      expect(IntegrationStatus.PENDING_AUTH).toBe("PENDING_AUTH");
      expect(IntegrationStatus.ERROR).toBe("ERROR");

      // IntegrationAuthType
      expect(IntegrationAuthType.OAUTH2).toBe("OAUTH2");
      expect(IntegrationAuthType.API_KEY).toBe("API_KEY");
      expect(IntegrationAuthType.WEBHOOK_SECRET).toBe("WEBHOOK_SECRET");

      // SyncDirection & SyncTrigger & SyncStatus
      expect(SyncDirection.INBOUND).toBe("INBOUND");
      expect(SyncDirection.OUTBOUND).toBe("OUTBOUND");
      expect(SyncTrigger.MANUAL).toBe("MANUAL");
      expect(SyncTrigger.SCHEDULED).toBe("SCHEDULED");
      expect(SyncTrigger.WEBHOOK).toBe("WEBHOOK");
      expect(SyncStatus.PENDING).toBe("PENDING");
      expect(SyncStatus.RUNNING).toBe("RUNNING");
      expect(SyncStatus.SUCCESS).toBe("SUCCESS");
      expect(SyncStatus.PARTIAL_SUCCESS).toBe("PARTIAL_SUCCESS");
      expect(SyncStatus.FAILED).toBe("FAILED");

      // WebhookEventStatus
      expect(WebhookEventStatus.PENDING).toBe("PENDING");
      expect(WebhookEventStatus.PROCESSING).toBe("PROCESSING");
      expect(WebhookEventStatus.PROCESSED).toBe("PROCESSED");
      expect(WebhookEventStatus.FAILED).toBe("FAILED");
      expect(WebhookEventStatus.IGNORED).toBe("IGNORED");
    });
  });

  describe("Schema & Migration Structural Checks", () => {
    it("should contain all 7 Integration Engine models in schema.prisma", () => {
      const requiredModels = [
        "model Integration {",
        "model IntegrationCredential {",
        "model IntegrationMapping {",
        "model SyncRun {",
        "model SyncError {",
        "model SyncCursor {",
        "model WebhookEvent {",
      ];
      for (const model of requiredModels) {
        expect(schemaText).toContain(model);
      }
    });

    it("should contain all 8 Integration Engine enums in schema.prisma", () => {
      const requiredEnums = [
        "enum IntegrationProvider {",
        "enum IntegrationCategory {",
        "enum IntegrationStatus {",
        "enum IntegrationAuthType {",
        "enum SyncDirection {",
        "enum SyncTrigger {",
        "enum SyncStatus {",
        "enum WebhookEventStatus {",
      ];
      for (const en of requiredEnums) {
        expect(schemaText).toContain(en);
      }
    });

    it("should have organizationId on all Integration Engine models (tenant scoping)", () => {
      const models = [
        "Integration",
        "IntegrationCredential",
        "IntegrationMapping",
        "SyncRun",
        "SyncError",
        "SyncCursor",
        "WebhookEvent",
      ];
      for (const model of models) {
        const modelRegex = new RegExp(
          `model ${model} \\{[^}]*organizationId\\s+String`,
          "s"
        );
        expect(schemaText).toMatch(modelRegex);
      }
    });

    it("should have composite unique constraints on Integration Engine models", () => {
      expect(schemaText).toContain(
        '@@unique([organizationId, provider, name])'
      );
      expect(schemaText).toContain(
        '@@unique([organizationId, integrationId, sourceEntity, targetEntity, direction])'
      );
      expect(schemaText).toContain(
        '@@unique([organizationId, integrationId, entityType, cursorKey])'
      );
      expect(schemaText).toContain(
        '@@unique([organizationId, source, eventId])'
      );
    });

    it("should have Organization back-relations for all Integration Engine models", () => {
      const relations = [
        "integrations          Integration[]",
        "integrationCredentials IntegrationCredential[]",
        "integrationMappings   IntegrationMapping[]",
        "syncRuns              SyncRun[]",
        "syncErrors            SyncError[]",
        "syncCursors           SyncCursor[]",
        "webhookEvents         WebhookEvent[]",
      ];
      for (const rel of relations) {
        expect(schemaText).toContain(rel);
      }
    });

    it("migration SQL file should exist and contain the Integration Engine DDL", () => {
      const migrationPath = path.resolve(
        __dirname,
        "../../prisma/migrations/20260824140000_add_integration_engine_persistence/migration.sql"
      );
      expect(fs.existsSync(migrationPath)).toBe(true);
      const sql = fs.readFileSync(migrationPath, "utf-8");
      expect(sql).toContain('CREATE TABLE "Integration"');
      expect(sql).toContain('CREATE TABLE "IntegrationCredential"');
      expect(sql).toContain('CREATE TABLE "IntegrationMapping"');
      expect(sql).toContain('CREATE TABLE "SyncRun"');
      expect(sql).toContain('CREATE TABLE "SyncError"');
      expect(sql).toContain('CREATE TABLE "SyncCursor"');
      expect(sql).toContain('CREATE TABLE "WebhookEvent"');
      expect(sql).toContain('CREATE TYPE "IntegrationProvider" AS ENUM');
      expect(sql).toContain('CREATE UNIQUE INDEX "Integration_organizationId_provider_name_key"');
    });
  });

  describe("Seed Execution & Scoping Logic", () => {
    it("should seed realistic fixtures for organization 'zyoris'", async () => {
      const mockOrg = { id: "org_zyoris_123", name: "Zyoris", slug: "zyoris" };
      const mockHubspot = { id: "int_hubspot_1", organizationId: mockOrg.id, provider: "HUBSPOT", name: "HubSpot Production CRM" };
      const mockStripe = { id: "int_stripe_1", organizationId: mockOrg.id, provider: "STRIPE", name: "Stripe Billing & Invoicing" };
      const mockHubspotSyncRun = { id: "run_hubspot_1", organizationId: mockOrg.id, integrationId: mockHubspot.id };
      const mockStripeSyncRun = { id: "run_stripe_1", organizationId: mockOrg.id, integrationId: mockStripe.id };

      mockPrisma.organization.upsert.mockResolvedValue(mockOrg);
      mockPrisma.integration.upsert
        .mockResolvedValueOnce(mockHubspot)
        .mockResolvedValueOnce(mockStripe);
      mockPrisma.integrationCredential.findFirst.mockResolvedValue(null);
      mockPrisma.integrationCredential.create.mockResolvedValue({ id: "cred_1" });
      mockPrisma.integrationMapping.upsert.mockResolvedValue({ id: "map_1" });
      mockPrisma.syncCursor.upsert.mockResolvedValue({ id: "cur_1" });
      mockPrisma.syncRun.create
        .mockResolvedValueOnce(mockHubspotSyncRun)
        .mockResolvedValueOnce(mockStripeSyncRun);
      mockPrisma.syncError.createMany.mockResolvedValue({ count: 2 });
      mockPrisma.webhookEvent.upsert.mockResolvedValue({ id: "evt_1" });

      await seedIntegrationEngine();

      // Verify organization was resolved with correct slug
      expect(mockPrisma.organization.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ where: { slug: "zyoris" } })
      );

      // Verify integrations were upserted with organizationId scoping
      expect(mockPrisma.integration.upsert).toHaveBeenCalledTimes(2);
      expect(mockPrisma.integration.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { organizationId_provider_name: { organizationId: mockOrg.id, provider: "HUBSPOT", name: "HubSpot Production CRM" } },
        })
      );
      expect(mockPrisma.integration.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { organizationId_provider_name: { organizationId: mockOrg.id, provider: "STRIPE", name: "Stripe Billing & Invoicing" } },
        })
      );

      // Verify credentials scoped to organizationId
      expect(mockPrisma.integrationCredential.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ organizationId: mockOrg.id, integrationId: mockHubspot.id, authType: "OAUTH2" }),
        })
      );
      expect(mockPrisma.integrationCredential.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ organizationId: mockOrg.id, integrationId: mockStripe.id, authType: "API_KEY" }),
        })
      );

      // Verify sync run and errors
      expect(mockPrisma.syncRun.create).toHaveBeenCalledTimes(2);
      expect(mockPrisma.syncError.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.arrayContaining([
            expect.objectContaining({ organizationId: mockOrg.id, syncRunId: mockStripeSyncRun.id, errorCode: "INVALID_CUSTOMER_REFERENCE" }),
            expect.objectContaining({ organizationId: mockOrg.id, syncRunId: mockStripeSyncRun.id, errorCode: "CURRENCY_MISMATCH" }),
          ]),
        })
      );

      // Verify webhook events
      expect(mockPrisma.webhookEvent.upsert).toHaveBeenCalledTimes(2);
    });
  });
});
