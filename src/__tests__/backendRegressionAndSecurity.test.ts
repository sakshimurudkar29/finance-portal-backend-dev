import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { CredentialVaultService } from "../services/credentialVault.service";
import { SyncRunService } from "../services/syncRun.service";
import { recordIntegrationAuditEvent } from "../services/integrationAudit.service";

jest.mock("../lib/prisma", () => ({
  prisma: {
    $queryRaw: jest.fn(),
    integration: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    integrationCredential: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    integrationMapping: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    syncRun: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    syncError: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    auditLog: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
  },
}));

const mockPrisma = prisma as any;

describe("Final Backend Regression, Security & Production Validation Suite", () => {
  const orgA = "org_alpha_1111";
  const orgB = "org_beta_2222";
  const userAdminA = "usr_admin_alpha";
  const userViewerA = "usr_viewer_alpha";
  const userAdminB = "usr_admin_beta";

  let adminTokenOrgA: string;
  let viewerTokenOrgA: string;
  let adminTokenOrgB: string;

  const integrationOrgA = "int_salesforce_alpha";
  const runIdOrgA = "run_alpha_100";
  const errorIdRetryableOrgA = "err_retryable_alpha";
  const errorIdNonRetryableOrgA = "err_non_retryable_alpha";
  const mappingIdOrgA = "map_contact_alpha";

  let storedIntegrations: any[] = [];
  let storedCredentials: any[] = [];
  let storedMappings: any[] = [];
  let storedSyncRuns: any[] = [];
  let storedSyncErrors: any[] = [];
  let storedAuditLogs: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedIntegrations = [];
    storedCredentials = [];
    storedMappings = [];
    storedSyncRuns = [];
    storedSyncErrors = [];
    storedAuditLogs = [];

    adminTokenOrgA = signAccessToken({
      userId: userAdminA,
      role: "ADMIN",
      organizationId: orgA,
    });

    viewerTokenOrgA = signAccessToken({
      userId: userViewerA,
      role: "EMPLOYEE",
      organizationId: orgA,
    });

    adminTokenOrgB = signAccessToken({
      userId: userAdminB,
      role: "ADMIN",
      organizationId: orgB,
    });

    // Mock Users
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userAdminA) return { id: userAdminA, role: "ADMIN", isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userViewerA) return { id: userViewerA, role: "EMPLOYEE", isActive: true, isSuspended: false, organizationId: orgA };
      if (where.id === userAdminB) return { id: userAdminB, role: "ADMIN", isActive: true, isSuspended: false, organizationId: orgB };
      return null;
    });

    // Seed Integration for Org A
    storedIntegrations.push({
      id: integrationOrgA,
      organizationId: orgA,
      name: "Salesforce CRM",
      provider: "SALESFORCE",
      category: "CRM",
      status: "ACTIVE",
      enabled: true,
      lastSyncedAt: new Date(),
      errorCount: 0,
      config: { baseUrl: "https://api.salesforce.com" },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Seed Credential for Org A (Encrypted at rest)
    const encryptedSecret = CredentialVaultService.encrypt("super-secret-api-key-12345");
    storedCredentials.push({
      id: "cred_alpha_1",
      organizationId: orgA,
      integrationId: integrationOrgA,
      authType: "API_KEY",
      encryptedApiKey: encryptedSecret,
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Seed Mapping for Org A
    storedMappings.push({
      id: mappingIdOrgA,
      organizationId: orgA,
      integrationId: integrationOrgA,
      sourceEntity: "Contact",
      targetEntity: "Customer",
      direction: "INBOUND",
      fieldMappings: [{ sourceField: "Email", targetField: "email" }],
      transformRules: [],
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Seed SyncRun for Org A
    storedSyncRuns.push({
      id: runIdOrgA,
      organizationId: orgA,
      integrationId: integrationOrgA,
      entityType: "Contact",
      direction: "INBOUND",
      trigger: "MANUAL",
      status: "RUNNING",
      totalRecords: 100,
      processedRecords: 90,
      successfulRecords: 85,
      skippedRecords: 3,
      failedRecords: 2,
      startedAt: new Date(Date.now() - 60000),
      createdAt: new Date(Date.now() - 60000),
      updatedAt: new Date(),
    });

    // Seed Retryable & Non-Retryable SyncErrors for Org A
    storedSyncErrors.push({
      id: errorIdRetryableOrgA,
      organizationId: orgA,
      syncRunId: runIdOrgA,
      externalId: "rec_timeout_1",
      entityType: "Contact",
      errorCode: "ETIMEDOUT",
      errorMessage: "Connection timed out with Bearer [REDACTED]",
      retryable: true,
      retryCount: 0,
      resolved: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    storedSyncErrors.push({
      id: errorIdNonRetryableOrgA,
      organizationId: orgA,
      syncRunId: runIdOrgA,
      externalId: "rec_invalid_2",
      entityType: "Contact",
      errorCode: "VALIDATION_ERROR",
      errorMessage: "Invalid email syntax",
      retryable: false,
      retryCount: 0,
      resolved: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Integration prisma mocks
    mockPrisma.integration.findFirst.mockImplementation(async ({ where }: any) => {
      return storedIntegrations.find(
        (i) => i.id === where.id && (!where.organizationId || i.organizationId === where.organizationId)
      ) || null;
    });

    mockPrisma.integration.findMany.mockImplementation(async ({ where }: any) => {
      return storedIntegrations.filter((i) => !where.organizationId || i.organizationId === where.organizationId);
    });

    // Credential prisma mocks
    mockPrisma.integrationCredential.findFirst.mockImplementation(async ({ where }: any) => {
      return storedCredentials.find(
        (c) => c.integrationId === where.integrationId && (!where.organizationId || c.organizationId === where.organizationId)
      ) || null;
    });

    // Mapping prisma mocks
    mockPrisma.integrationMapping.findFirst.mockImplementation(async ({ where }: any) => {
      return storedMappings.find(
        (m) => m.id === where.id && (!where.organizationId || m.organizationId === where.organizationId)
      ) || null;
    });

    mockPrisma.integrationMapping.findMany.mockImplementation(async ({ where }: any) => {
      return storedMappings.filter(
        (m) => m.integrationId === where.integrationId && (!where.organizationId || m.organizationId === where.organizationId)
      );
    });

    // SyncRun prisma mocks
    mockPrisma.syncRun.create.mockImplementation(async ({ data }: any) => {
      const newRecord = {
        id: `run_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        totalRecords: 0,
        processedRecords: 0,
        successfulRecords: 0,
        failedRecords: 0,
        skippedRecords: 0,
        startedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      storedSyncRuns.push(newRecord);
      return newRecord;
    });

    mockPrisma.syncRun.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedSyncRuns.findIndex((r) => r.id === where.id);
      if (idx >= 0) {
        storedSyncRuns[idx] = { ...storedSyncRuns[idx], ...data, updatedAt: new Date() };
        return storedSyncRuns[idx];
      }
      return null;
    });

    mockPrisma.syncRun.findFirst.mockImplementation(async ({ where }: any) => {
      return storedSyncRuns.find(
        (r) => r.id === where.id && (!where.organizationId || r.organizationId === where.organizationId)
      ) || null;
    });

    mockPrisma.syncRun.findMany.mockImplementation(async ({ where, skip, take }: any) => {
      let results = storedSyncRuns.filter(
        (r) => (!where.organizationId || r.organizationId === where.organizationId) &&
               (!where.integrationId || r.integrationId === where.integrationId)
      );
      if (skip !== undefined && take !== undefined) results = results.slice(skip, skip + take);
      return results;
    });

    mockPrisma.syncRun.count.mockImplementation(async ({ where }: any) => {
      return storedSyncRuns.filter(
        (r) => (!where.organizationId || r.organizationId === where.organizationId) &&
               (!where.integrationId || r.integrationId === where.integrationId)
      ).length;
    });

    // SyncError prisma mocks
    mockPrisma.syncError.create.mockImplementation(async ({ data }: any) => {
      const newErr = {
        id: `err_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        retryCount: 0,
        resolved: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      storedSyncErrors.push(newErr);
      return newErr;
    });

    mockPrisma.syncError.findFirst.mockImplementation(async ({ where, include }: any) => {
      const err = storedSyncErrors.find(
        (e) => e.id === where.id && (!where.organizationId || e.organizationId === where.organizationId)
      );
      if (!err) return null;
      if (include?.syncRun) {
        const parent = storedSyncRuns.find((r) => r.id === err.syncRunId);
        return { ...err, syncRun: parent || null };
      }
      return err;
    });

    mockPrisma.syncError.findMany.mockImplementation(async ({ where, skip, take }: any) => {
      let results = storedSyncErrors.filter((e) => {
        if (where.organizationId && e.organizationId !== where.organizationId) return false;
        if (where.syncRunId && e.syncRunId !== where.syncRunId) return false;
        if (where.syncRun?.integrationId) {
          const run = storedSyncRuns.find((r) => r.id === e.syncRunId);
          if (!run || run.integrationId !== where.syncRun.integrationId) return false;
        }
        return true;
      });
      if (skip !== undefined && take !== undefined) results = results.slice(skip, skip + take);
      return results;
    });

    mockPrisma.syncError.count.mockImplementation(async () => storedSyncErrors.length);

    mockPrisma.syncError.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedSyncErrors.findIndex((e) => e.id === where.id);
      if (idx >= 0) {
        storedSyncErrors[idx] = { ...storedSyncErrors[idx], ...data, updatedAt: new Date() };
        return storedSyncErrors[idx];
      }
      return null;
    });

    // AuditLog mocks
    mockPrisma.auditLog.create.mockImplementation(async ({ data }: any) => {
      const log = { id: `audit_${Date.now()}`, ...data, createdAt: new Date() };
      storedAuditLogs.push(log);
      return log;
    });

    // Database raw query for health check
    mockPrisma.$queryRaw.mockResolvedValue([{ 1: 1 }]);
  });

  describe("1. Health Check Endpoints", () => {
    it("should return 200 OK for /health", async () => {
      const res = await request(app).get("/health");
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ok");
      expect(res.body.db).toBe("reachable");
    });

    it("should return 200 OK for /health/live", async () => {
      const res = await request(app).get("/health/live");
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ok");
      expect(res.body.uptime).toBeDefined();
    });

    it("should return 200 OK for /health/ready when database is reachable", async () => {
      const res = await request(app).get("/health/ready");
      expect(res.status).toBe(200);
      expect(res.body.status).toBe("ok");
      expect(res.body.db).toBe("ready");
    });

    it("should return 503 for /health/ready when database fails", async () => {
      mockPrisma.$queryRaw.mockRejectedValueOnce(new Error("Database connection timeout"));
      const res = await request(app).get("/health/ready");
      expect(res.status).toBe(503);
      expect(res.body.status).toBe("unhealthy");
    });
  });

  describe("2. Cross-Tenant Isolation Regression", () => {
    it("should reject Org B querying Org A's integration instance (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${integrationOrgA}`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);
      expect(res.status).toBe(404);
    });

    it("should reject Org B querying Org A's dashboard (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${integrationOrgA}/dashboard`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);
      expect(res.status).toBe(404);
    });

    it("should reject Org B querying Org A's sync runs (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${integrationOrgA}/sync-runs`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);
      expect(res.status).toBe(404);
    });

    it("should reject Org B querying Org A's sync errors (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${integrationOrgA}/sync-errors`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);
      expect(res.status).toBe(404);
    });

    it("should reject Org B retrying Org A's sync error (404 NOT_FOUND)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${integrationOrgA}/sync-errors/${errorIdRetryableOrgA}/retry`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);
      expect(res.status).toBe(404);
    });
  });

  describe("3. Role-Based Access Control (RBAC) Regression", () => {
    it("should allow ADMIN to view and configure integration mappings", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${integrationOrgA}/mappings`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);
      expect(res.status).toBe(200);
    });

    it("should reject VIEWER from modifying integration mappings (403 FORBIDDEN)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${integrationOrgA}/mappings`)
        .send({
          sourceEntity: "Contact",
          sourceField: "email",
          targetEntity: "Customer",
          targetField: "email",
          status: "ACTIVE",
        })
        .set("Authorization", `Bearer ${viewerTokenOrgA}`);
      expect(res.status).toBe(403);
    });
  });

  describe("4. Secret Handling, Encryption & Scrubbing Regression", () => {
    it("should verify secrets are encrypted with AES-256-GCM at rest", () => {
      const plainSecret = "sk_live_very_secret_key_12345";
      const encrypted = CredentialVaultService.encrypt(plainSecret);
      expect(encrypted).toMatch(/^v1:[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+/);
      expect(encrypted).not.toContain(plainSecret);

      const decrypted = CredentialVaultService.decrypt(encrypted);
      expect(decrypted).toBe(plainSecret);
    });

    it("should scrub credentials and passwords from audit event logs", async () => {
      await recordIntegrationAuditEvent(
        orgA,
        "INTEGRATION_CREDENTIALS_ROTATED",
        {
          integrationId: integrationOrgA,
          apiKey: "secret_api_key_abcdef",
          token: "secret_token_12345",
          password: "my_password",
          safeNote: "monthly_rotation",
        },
        userAdminA
      );

      expect(storedAuditLogs.length).toBeGreaterThanOrEqual(1);
      const log = storedAuditLogs[storedAuditLogs.length - 1];
      expect(log.metadata.apiKey).toBe("[REDACTED]");
      expect(log.metadata.token).toBe("[REDACTED]");
      expect(log.metadata.password).toBe("[REDACTED]");
      expect(log.metadata.safeNote).toBe("monthly_rotation");
    });
  });

  describe("5. Retry Guard & Client Override Protection", () => {
    it("should allow retrying a backend-classified retryable error", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${integrationOrgA}/sync-errors/${errorIdRetryableOrgA}/retry`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.error.resolved).toBe(true);
    });

    it("should REJECT retry request for a non-retryable error (400 NON_RETRYABLE_ERROR)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${integrationOrgA}/sync-errors/${errorIdNonRetryableOrgA}/retry`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("NON_RETRYABLE_ERROR");
    });

    it("should reject client attempt to override backend retryability classification", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${integrationOrgA}/sync-errors/${errorIdNonRetryableOrgA}/retry`)
        .send({ retryable: true, override: true })
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("NON_RETRYABLE_ERROR");
    });
  });

  describe("6. Partial Failures & Counter Integrity", () => {
    it("should accurately maintain non-negative counters on mixed batch operations", async () => {
      const run = await SyncRunService.createSyncRun(orgA, integrationOrgA);
      await SyncRunService.startSyncRun(orgA, run.id);

      // Record mixed batch: 50 fetched, 40 created, 8 updated, 2 skipped
      const p1 = await SyncRunService.recordProgress(orgA, run.id, {
        fetched: 50,
        created: 40,
        updated: 8,
        skipped: 2,
      });

      // Record 1 error
      await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: integrationOrgA,
        syncRunId: run.id,
        recordId: "rec_batch_err_1",
        reason: "Field mapping error",
        retryable: false,
      });

      const finalized = await SyncRunService.completeSyncRun(orgA, run.id);
      expect(finalized.status).toBe("PARTIAL_SUCCESS");
      expect(finalized.fetched).toBe(50);
      expect(finalized.created).toBe(40);
      expect(finalized.updated).toBe(8);
      expect(finalized.skipped).toBe(2);
      expect(finalized.failed).toBe(1);
    });
  });
});

