import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import { SyncRunService } from "../services/syncRun.service";
import { IntegrationDashboardService } from "../services/integrationDashboard.service";
import { recordIntegrationAuditEvent } from "../services/integrationAudit.service";

jest.mock("../lib/prisma", () => ({
  prisma: {
    integration: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    syncRun: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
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

describe("Integration Dashboard, Retry Guards & Audit Events", () => {
  const orgA = "org_aaaa_1111";
  const orgB = "org_bbbb_2222";
  const userA = "usr_user_aaaa";
  const userB = "usr_user_bbbb";

  let adminTokenOrgA: string;
  let adminTokenOrgB: string;

  const sampleIntegrationId = "int_hubspot_001";
  let storedIntegrations: any[] = [];
  let storedSyncRuns: any[] = [];
  let storedSyncErrors: any[] = [];
  let storedAuditLogs: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedIntegrations = [];
    storedSyncRuns = [];
    storedSyncErrors = [];
    storedAuditLogs = [];

    adminTokenOrgA = signAccessToken({
      userId: userA,
      role: "ADMIN",
      organizationId: orgA,
    });

    adminTokenOrgB = signAccessToken({
      userId: userB,
      role: "ADMIN",
      organizationId: orgB,
    });

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === userA) {
        return { id: userA, isActive: true, isSuspended: false, organizationId: orgA };
      }
      if (where.id === userB) {
        return { id: userB, isActive: true, isSuspended: false, organizationId: orgB };
      }
      return null;
    });

    // Integration mocks
    const defaultIntegration = {
      id: sampleIntegrationId,
      organizationId: orgA,
      name: "HubSpot CRM",
      provider: "HUBSPOT",
      category: "CRM",
      status: "ACTIVE",
      enabled: true,
      lastSyncedAt: new Date(Date.now() - 3600 * 1000),
      errorCount: 0,
      config: { syncFrequencyMinutes: 60 },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    storedIntegrations.push(defaultIntegration);

    mockPrisma.integration.findFirst.mockImplementation(async ({ where }: any) => {
      return storedIntegrations.find(
        (i) =>
          i.id === where.id &&
          (!where.organizationId || i.organizationId === where.organizationId)
      ) || null;
    });

    mockPrisma.integration.findMany.mockImplementation(async ({ where }: any) => {
      return storedIntegrations.filter(
        (i) => !where.organizationId || i.organizationId === where.organizationId
      );
    });

    mockPrisma.integration.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedIntegrations.findIndex((i) => i.id === where.id);
      if (idx >= 0) {
        storedIntegrations[idx] = { ...storedIntegrations[idx], ...data, updatedAt: new Date() };
        return storedIntegrations[idx];
      }
      return null;
    });

    // SyncRun mocks
    mockPrisma.syncRun.create.mockImplementation(async ({ data }: any) => {
      const newRecord = {
        id: `run_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedSyncRuns.push(newRecord);
      return newRecord;
    });

    mockPrisma.syncRun.findFirst.mockImplementation(async ({ where }: any) => {
      return storedSyncRuns.find(
        (r) =>
          r.id === where.id &&
          (!where.organizationId || r.organizationId === where.organizationId) &&
          (!where.integrationId || r.integrationId === where.integrationId)
      ) || null;
    });

    mockPrisma.syncRun.findMany.mockImplementation(async ({ where }: any) => {
      return storedSyncRuns.filter(
        (r) =>
          (!where.organizationId || r.organizationId === where.organizationId) &&
          (!where.integrationId || r.integrationId === where.integrationId)
      );
    });

    mockPrisma.syncRun.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedSyncRuns.findIndex((r) => r.id === where.id);
      if (idx >= 0) {
        storedSyncRuns[idx] = { ...storedSyncRuns[idx], ...data, updatedAt: new Date() };
        return storedSyncRuns[idx];
      }
      return null;
    });

    // SyncError mocks
    mockPrisma.syncError.create.mockImplementation(async ({ data }: any) => {
      const newRecord = {
        id: `err_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        ...data,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      storedSyncErrors.push(newRecord);
      return newRecord;
    });

    mockPrisma.syncError.findFirst.mockImplementation(async ({ where, include }: any) => {
      const err = storedSyncErrors.find(
        (e) =>
          e.id === where.id &&
          (!where.organizationId || e.organizationId === where.organizationId)
      );
      if (!err) return null;
      if (include?.syncRun) {
        const parentRun = storedSyncRuns.find((r) => r.id === err.syncRunId);
        return { ...err, syncRun: parentRun || null };
      }
      return err;
    });

    mockPrisma.syncError.findMany.mockImplementation(async ({ where, take }: any) => {
      let filtered = storedSyncErrors.filter((e) => {
        if (where.organizationId && e.organizationId !== where.organizationId) return false;
        if (where.syncRun?.integrationId) {
          const run = storedSyncRuns.find((r) => r.id === e.syncRunId);
          if (!run || run.integrationId !== where.syncRun.integrationId) return false;
        }
        return true;
      });
      if (take) filtered = filtered.slice(0, take);
      return filtered;
    });

    mockPrisma.syncError.update.mockImplementation(async ({ where, data }: any) => {
      const idx = storedSyncErrors.findIndex((e) => e.id === where.id);
      if (idx >= 0) {
        const curRetry = data.retryCount?.increment ? (storedSyncErrors[idx].retryCount || 0) + 1 : data.retryCount ?? storedSyncErrors[idx].retryCount;
        storedSyncErrors[idx] = { ...storedSyncErrors[idx], ...data, retryCount: curRetry, updatedAt: new Date() };
        return storedSyncErrors[idx];
      }
      return null;
    });

    // AuditLog mocks
    mockPrisma.auditLog.create.mockImplementation(async ({ data }: any) => {
      const newLog = {
        id: `audit_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        ...data,
        createdAt: new Date(),
      };
      storedAuditLogs.push(newLog);
      return newLog;
    });
  });

  describe("1. Integration Dashboard & Live Health APIs", () => {
    beforeEach(async () => {
      // Seed sync run and errors
      const run1 = await SyncRunService.createSyncRun(orgA, sampleIntegrationId, {
        direction: "INBOUND",
        trigger: "MANUAL",
        entityType: "Contact",
        status: "SUCCESS",
      });
      await SyncRunService.recordProgress(orgA, run1.id, { fetched: 100, created: 80, updated: 20 });
      await SyncRunService.completeSyncRun(orgA, run1.id);

      const run2 = await SyncRunService.createSyncRun(orgA, sampleIntegrationId, {
        direction: "INBOUND",
        trigger: "SCHEDULED",
        entityType: "Deal",
        status: "SUCCESS",
      });
      await SyncRunService.recordProgress(orgA, run2.id, { fetched: 50, created: 40, skipped: 10 });
      await SyncRunService.completeSyncRun(orgA, run2.id);
    });

    it("should return integration dashboard with live health, last/next sync, and aggregate counters (GET /api/v1/integrations/:id/dashboard)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/dashboard`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.integration).toBeDefined();
      expect(res.body.integration.id).toBe(sampleIntegrationId);
      expect(res.body.integration.health).toBe("HEALTHY");
      expect(res.body.integration.lastSuccessfulSync).toBeDefined();
      expect(res.body.integration.nextScheduledSync).toBeDefined();
      expect(res.body.integration.syncFrequencyMinutes).toBe(60);

      // Verify aggregate counters: 100 + 50 = 150 fetched, 80 + 40 = 120 created, 20 updated, 10 skipped
      expect(res.body.metrics.totalRuns).toBe(2);
      expect(res.body.metrics.successfulRuns).toBe(2);
      expect(res.body.metrics.aggregateCounters.fetched).toBe(150);
      expect(res.body.metrics.aggregateCounters.created).toBe(120);
      expect(res.body.metrics.aggregateCounters.updated).toBe(20);
      expect(res.body.metrics.aggregateCounters.skipped).toBe(10);
      expect(res.body.metrics.aggregateCounters.failed).toBe(0);
      expect(res.body.recentRuns.length).toBe(2);
    });

    it("should return organization-wide dashboard overview (GET /api/v1/integrations/dashboard)", async () => {
      const res = await request(app)
        .get("/api/v1/integrations/dashboard")
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.overview).toBeDefined();
      expect(res.body.overview.totalIntegrations).toBe(1);
      expect(res.body.overview.healthyIntegrations).toBe(1);
      expect(res.body.overview.aggregateCounters.fetched).toBe(150);
      expect(res.body.integrations.length).toBe(1);
    });
  });

  describe("2. Sync Error Detail & Strict Retry Guard", () => {
    let retryableErrorId: string;
    let nonRetryableErrorId: string;

    beforeEach(async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);

      // Create a retryable error (timeout/network)
      const err1 = await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        syncRunId: run.id,
        recordId: "contact_retryable_1",
        field: "email",
        reason: "Gateway timeout 504",
        retryable: true,
      });
      retryableErrorId = err1.id;

      // Create a non-retryable error (validation/bad data)
      const err2 = await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        syncRunId: run.id,
        recordId: "contact_non_retryable_2",
        field: "phone",
        reason: "Invalid email syntax",
        retryable: false,
      });
      nonRetryableErrorId = err2.id;
    });

    it("should retrieve individual sync error detail (GET /api/v1/integrations/:id/sync-errors/:errorId)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-errors/${retryableErrorId}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(retryableErrorId);
      expect(res.body.retryable).toBe(true);
      expect(res.body.parentRun).toBeDefined();
    });

    it("should allow retrying a backend-classified retryable error (POST /api/v1/integrations/:id/sync-errors/:errorId/retry)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/sync-errors/${retryableErrorId}/retry`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.error.resolved).toBe(true);
      expect(res.body.error.retryCount).toBe(1);
      expect(res.body.retryRun).toBeDefined();
      expect(res.body.retryRun.status).toBe("RUNNING");

      // Verify audit event was emitted
      expect(storedAuditLogs.length).toBeGreaterThanOrEqual(1);
      const retryAudit = storedAuditLogs.find((l) => l.action === "INTEGRATION_SYNC_ERROR_RETRIED");
      expect(retryAudit).toBeDefined();
      expect(retryAudit.metadata.errorId).toBe(retryableErrorId);
    });

    it("should REJECT retry request for a non-retryable error with HTTP 400 (NON_RETRYABLE_ERROR)", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/sync-errors/${nonRetryableErrorId}/retry`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("NON_RETRYABLE_ERROR");
      expect(res.body.message).toContain("non-retryable");
    });

    it("should ignore client payload attempting to force retryable: true on a non-retryable error", async () => {
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/sync-errors/${nonRetryableErrorId}/retry`)
        .send({ retryable: true, force: true })
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toBe("NON_RETRYABLE_ERROR");
    });
  });

  describe("3. Audit Events & Secret Protection", () => {
    it("should record audit events without leaking tokens or passwords", async () => {
      await recordIntegrationAuditEvent(
        orgA,
        "INTEGRATION_CREDENTIALS_ROTATED",
        {
          integrationId: sampleIntegrationId,
          apiKey: "secret_live_apikey_99999",
          clientSecret: "very_secret_client_token",
          safeMeta: "rotate_key_test",
        },
        userA
      );

      expect(storedAuditLogs.length).toBeGreaterThanOrEqual(1);
      const auditLog = storedAuditLogs[storedAuditLogs.length - 1];
      expect(auditLog.action).toBe("INTEGRATION_CREDENTIALS_ROTATED");
      expect(auditLog.metadata.apiKey).toBe("[REDACTED]");
      expect(auditLog.metadata.clientSecret).toBe("[REDACTED]");
      expect(auditLog.metadata.safeMeta).toBe("rotate_key_test");
    });
  });

  describe("4. Security & Tenant Isolation", () => {
    it("should reject unauthenticated requests to dashboard (401 UNAUTHORIZED)", async () => {
      const res = await request(app).get(`/api/v1/integrations/${sampleIntegrationId}/dashboard`);
      expect(res.status).toBe(401);
    });

    it("should enforce tenant isolation (Org B cannot view Org A dashboard -> 404)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/dashboard`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);

      expect(res.status).toBe(404);
    });
  });
});

