import request from "supertest";
import { prisma } from "../lib/prisma";
import { signAccessToken } from "../middleware/auth";
import app from "../app";
import {
  isRetryableError,
  sanitizeSecretText,
  SyncRunService,
} from "../services/syncRun.service";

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
    user: {
      findUnique: jest.fn(),
    },
  },
}));

const mockPrisma = prisma as any;

describe("SyncRun Lifecycle, Progress Tracking & SyncError Management", () => {
  const orgA = "org_aaaa_1111";
  const orgB = "org_bbbb_2222";
  const userA = "usr_user_aaaa";
  const userB = "usr_user_bbbb";

  let adminTokenOrgA: string;
  let adminTokenOrgB: string;

  const sampleIntegrationId = "int_hubspot_001";
  const sampleRunId = "run_test_12345";

  let storedSyncRuns: any[] = [];
  let storedSyncErrors: any[] = [];

  beforeEach(() => {
    jest.clearAllMocks();
    storedSyncRuns = [];
    storedSyncErrors = [];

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

    // Default integration mock
    mockPrisma.integration.findFirst.mockImplementation(async ({ where }: any) => {
      if (where.id === sampleIntegrationId && where.organizationId === orgA) {
        return {
          id: sampleIntegrationId,
          organizationId: orgA,
          name: "HubSpot CRM",
          provider: "HUBSPOT",
          status: "ACTIVE",
          enabled: true,
        };
      }
      return null;
    });

    mockPrisma.integration.update.mockImplementation(async ({ where, data }: any) => {
      return { id: where.id, ...data };
    });

    // SyncRun mock implementations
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

    mockPrisma.syncRun.findFirst.mockImplementation(async ({ where, include }: any) => {
      const run = storedSyncRuns.find(
        (r) =>
          r.id === where.id &&
          (!where.organizationId || r.organizationId === where.organizationId) &&
          (!where.integrationId || r.integrationId === where.integrationId)
      );
      if (!run) return null;
      if (include?.errors) {
        const errors = storedSyncErrors.filter((e) => e.syncRunId === run.id);
        return { ...run, errors };
      }
      return run;
    });

    mockPrisma.syncRun.update.mockImplementation(async ({ where, data }: any) => {
      const index = storedSyncRuns.findIndex((r) => r.id === where.id);
      if (index >= 0) {
        storedSyncRuns[index] = { ...storedSyncRuns[index], ...data, updatedAt: new Date() };
        return storedSyncRuns[index];
      }
      return null;
    });

    mockPrisma.syncRun.findMany.mockImplementation(async ({ where, skip, take }: any) => {
      let filtered = storedSyncRuns.filter(
        (r) =>
          (!where.organizationId || r.organizationId === where.organizationId) &&
          (!where.integrationId || r.integrationId === where.integrationId) &&
          (!where.status || r.status === where.status)
      );
      if (skip !== undefined && take !== undefined) {
        filtered = filtered.slice(skip, skip + take);
      }
      return filtered;
    });

    mockPrisma.syncRun.count.mockImplementation(async ({ where }: any) => {
      return storedSyncRuns.filter(
        (r) =>
          (!where.organizationId || r.organizationId === where.organizationId) &&
          (!where.integrationId || r.integrationId === where.integrationId) &&
          (!where.status || r.status === where.status)
      ).length;
    });

    // SyncError mock implementations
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

    mockPrisma.syncError.findMany.mockImplementation(async ({ where, skip, take }: any) => {
      let filtered = storedSyncErrors.filter(
        (e) =>
          (!where.organizationId || e.organizationId === where.organizationId) &&
          (!where.syncRunId || e.syncRunId === where.syncRunId) &&
          (where.retryable === undefined || e.retryable === where.retryable)
      );
      if (skip !== undefined && take !== undefined) {
        filtered = filtered.slice(skip, skip + take);
      }
      return filtered;
    });

    mockPrisma.syncError.count.mockImplementation(async ({ where }: any) => {
      return storedSyncErrors.filter(
        (e) =>
          (!where.organizationId || e.organizationId === where.organizationId) &&
          (!where.syncRunId || e.syncRunId === where.syncRunId) &&
          (where.retryable === undefined || e.retryable === where.retryable)
      ).length;
    });
  });

  describe("1. SyncRun Service & Lifecycle", () => {
    it("should initialize a SyncRun in PENDING status with cursor and jobId", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId, {
        direction: "INBOUND",
        trigger: "MANUAL",
        entityType: "Contact",
        jobId: "job_queue_987",
        cursor: "cursor_page_1",
        status: "PENDING",
      });

      expect(run.id).toBeDefined();
      expect(run.integrationId).toBe(sampleIntegrationId);
      expect(run.status).toBe("PENDING");
      expect(run.jobId).toBe("job_queue_987");
      expect(run.cursor).toBe("cursor_page_1");
      expect(run.fetched).toBe(0);
      expect(run.created).toBe(0);
      expect(run.updated).toBe(0);
      expect(run.skipped).toBe(0);
      expect(run.failed).toBe(0);
      expect(run.startedAt).toBeDefined();
    });

    it("should transition SyncRun to RUNNING state", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);
      const running = await SyncRunService.startSyncRun(orgA, run.id, "job_running_123");

      expect(running.status).toBe("RUNNING");
      expect(running.jobId).toBe("job_running_123");
    });

    it("should atomically record progress counters without negative values", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);
      await SyncRunService.startSyncRun(orgA, run.id);

      // Batch 1: 50 fetched, 40 created, 10 updated
      const progress1 = await SyncRunService.recordProgress(
        orgA,
        run.id,
        { fetched: 50, created: 40, updated: 10 },
        "cursor_batch_1"
      );

      expect(progress1.fetched).toBe(50);
      expect(progress1.created).toBe(40);
      expect(progress1.updated).toBe(10);
      expect(progress1.cursor).toBe("cursor_batch_1");

      // Batch 2: 50 fetched, 30 created, 10 skipped
      const progress2 = await SyncRunService.recordProgress(
        orgA,
        run.id,
        { fetched: 50, created: 30, skipped: 10 },
        "cursor_batch_2"
      );

      expect(progress2.fetched).toBe(100);
      expect(progress2.created).toBe(70);
      expect(progress2.updated).toBe(10);
      expect(progress2.skipped).toBe(10);
      expect(progress2.cursor).toBe("cursor_batch_2");
    });

    it("should finalize SyncRun to SUCCESS and compute positive duration", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);
      await SyncRunService.startSyncRun(orgA, run.id);
      await SyncRunService.recordProgress(orgA, run.id, { fetched: 100, created: 80, updated: 20 });

      const completed = await SyncRunService.completeSyncRun(orgA, run.id);

      expect(completed.status).toBe("SUCCESS");
      expect(completed.endedAt).toBeDefined();
      expect(completed.duration).toBeGreaterThanOrEqual(0);
      expect(completed.created).toBe(80);
      expect(completed.updated).toBe(20);
      expect(completed.failed).toBe(0);
    });

    it("should complete SyncRun as PARTIAL_SUCCESS if failed records exist", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);
      await SyncRunService.startSyncRun(orgA, run.id);
      await SyncRunService.recordProgress(orgA, run.id, { fetched: 100, created: 90 });

      await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        syncRunId: run.id,
        recordId: "rec_failed_1",
        reason: "Invalid email",
      });

      const completed = await SyncRunService.completeSyncRun(orgA, run.id);

      expect(completed.status).toBe("PARTIAL_SUCCESS");
      expect(completed.failed).toBe(1);
    });

    it("should cancel an active SyncRun", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);
      await SyncRunService.startSyncRun(orgA, run.id);

      const cancelled = await SyncRunService.cancelSyncRun(orgA, sampleIntegrationId, run.id);
      expect(cancelled.status).toBe("CANCELLED");
      expect(cancelled.endedAt).toBeDefined();
    });
  });

  describe("2. SyncError Recording & Deterministic Retryability", () => {
    it("should classify rate limits and timeouts as retryable", () => {
      expect(isRetryableError({ statusCode: 429, message: "Too many requests" })).toBe(true);
      expect(isRetryableError({ code: "ETIMEDOUT", message: "Connection timed out" })).toBe(true);
      expect(isRetryableError({ code: "ECONNRESET", message: "Socket reset" })).toBe(true);
      expect(isRetryableError({ status: 503, message: "Service unavailable" })).toBe(true);
    });

    it("should classify validation, mapping, and auth errors as non-retryable", () => {
      expect(isRetryableError({ statusCode: 400, code: "VALIDATION_ERROR" })).toBe(false);
      expect(isRetryableError({ code: "REQUIRED_FIELDS_UNMAPPED", message: "email is required" })).toBe(false);
      expect(isRetryableError({ statusCode: 401, message: "Unauthorized" })).toBe(false);
      expect(isRetryableError({ statusCode: 403, message: "Forbidden" })).toBe(false);
      expect(isRetryableError({ statusCode: 404, message: "Resource not found" })).toBe(false);
    });

    it("should record SyncError and increment failed counter", async () => {
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId);

      const err = await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        syncRunId: run.id,
        recordId: "contact_123",
        field: "phone",
        reason: "Invalid phone number digits",
        retryable: false,
      });

      expect(err.id).toBeDefined();
      expect(err.syncRunId).toBe(run.id);
      expect(err.record).toBe("contact_123");
      expect(err.field).toBe("phone");
      expect(err.retryable).toBe(false);

      const updatedRun = await SyncRunService.getSyncRunById(orgA, sampleIntegrationId, run.id);
      expect(updatedRun.failed).toBe(1);
    });
  });

  describe("3. Secret Sanitization", () => {
    it("should sanitize Bearer tokens, API keys, and passwords from error messages", () => {
      const rawMsg = "Failed calling endpoint with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secret and api_key=secret_123456";
      const sanitized = sanitizeSecretText(rawMsg);

      expect(sanitized).not.toContain("secret_123456");
      expect(sanitized).toContain("[REDACTED]");
    });
  });

  describe("4. SyncRun & SyncError API Endpoints", () => {
    beforeEach(async () => {
      // Seed SyncRun and Errors
      const run = await SyncRunService.createSyncRun(orgA, sampleIntegrationId, {
        direction: "INBOUND",
        trigger: "MANUAL",
        entityType: "Contact",
        jobId: "job_seed_001",
        cursor: "page_1",
      });

      await SyncRunService.recordProgress(orgA, run.id, { fetched: 100, created: 95 });

      await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        syncRunId: run.id,
        recordId: "rec_err_1",
        field: "email",
        reason: "Invalid email format",
        retryable: false,
      });

      await SyncRunService.recordSyncError({
        organizationId: orgA,
        integrationId: sampleIntegrationId,
        syncRunId: run.id,
        recordId: "rec_err_2",
        reason: "Temporary gateway timeout",
        retryable: true,
      });
    });

    it("should list SyncRuns for an integration (GET /api/v1/integrations/:id/sync-runs)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-runs`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.syncRuns).toBeDefined();
      expect(res.body.syncRuns.length).toBeGreaterThanOrEqual(1);
      expect(res.body.total).toBeGreaterThanOrEqual(1);
      expect(res.body.syncRuns[0].fetched).toBe(100);
      expect(res.body.syncRuns[0].created).toBe(95);
      expect(res.body.syncRuns[0].failed).toBe(2);
    });

    it("should retrieve a single SyncRun with error summary (GET /api/v1/integrations/:id/sync-runs/:runId)", async () => {
      const run = storedSyncRuns[0];
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-runs/${run.id}`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(run.id);
      expect(res.body.errorSummary).toBeDefined();
      expect(res.body.errorSummary.totalErrors).toBe(2);
      expect(res.body.errorSummary.retryableErrors).toBe(1);
      expect(res.body.errorSummary.nonRetryableErrors).toBe(1);
    });

    it("should list SyncErrors for a specific run (GET /api/v1/integrations/:id/sync-runs/:runId/errors)", async () => {
      const run = storedSyncRuns[0];
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-runs/${run.id}/errors`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeDefined();
      expect(res.body.errors.length).toBe(2);
      expect(res.body.total).toBe(2);
    });

    it("should filter SyncErrors by retryable flag", async () => {
      const run = storedSyncRuns[0];
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-runs/${run.id}/errors?retryable=true`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.errors.length).toBe(1);
      expect(res.body.errors[0].retryable).toBe(true);
    });

    it("should list all SyncErrors across integration (GET /api/v1/integrations/:id/sync-errors)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-errors`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.errors).toBeDefined();
      expect(res.body.total).toBe(2);
    });

    it("should cancel an active sync run via API (POST /api/v1/integrations/:id/sync-runs/:runId/cancel)", async () => {
      const run = storedSyncRuns[0];
      const res = await request(app)
        .post(`/api/v1/integrations/${sampleIntegrationId}/sync-runs/${run.id}/cancel`)
        .set("Authorization", `Bearer ${adminTokenOrgA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.syncRun.status).toBe("CANCELLED");
    });
  });

  describe("5. Tenant Isolation & Security", () => {
    it("should reject unauthenticated requests (401 UNAUTHORIZED)", async () => {
      const res = await request(app).get(`/api/v1/integrations/${sampleIntegrationId}/sync-runs`);
      expect(res.status).toBe(401);
    });

    it("should enforce tenant isolation (Org B cannot read Org A sync runs -> 404)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-runs`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);

      expect(res.status).toBe(404);
    });

    it("should enforce tenant isolation for sync errors (Org B -> 404)", async () => {
      const res = await request(app)
        .get(`/api/v1/integrations/${sampleIntegrationId}/sync-errors`)
        .set("Authorization", `Bearer ${adminTokenOrgB}`);

      expect(res.status).toBe(404);
    });
  });
});

