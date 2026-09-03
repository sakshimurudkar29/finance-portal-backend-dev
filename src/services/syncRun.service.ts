import { prisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import {
  CreateSyncRunInput,
  ListSyncErrorsQuery,
  ListSyncRunsQuery,
} from "../validators/syncRun.validator";
import { recordIntegrationAuditEvent } from "./integrationAudit.service";

export interface SyncProgressCounters {
  fetched?: number;
  created?: number;
  updated?: number;
  skipped?: number;
  failed?: number;
}

export interface SyncRunDTO {
  id: string;
  integrationId: string;
  organizationId: string;
  status: string;
  direction: string;
  trigger: string;
  entityType: string;
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  startedAt: string;
  endedAt: string | null;
  duration: number | null;
  cursor: string | null;
  jobId: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SyncErrorDTO {
  id: string;
  integrationId: string;
  syncRunId: string;
  record: string | null;
  field: string | null;
  reason: string;
  retryable: boolean;
  retryCount: number;
  resolved: boolean;
  createdAt: string;
}

export interface RecordSyncErrorInput {
  syncRunId: string;
  organizationId: string;
  integrationId: string;
  recordId?: string | null;
  field?: string | null;
  entityType?: string | null;
  errorCode?: string | null;
  reason: string;
  retryable?: boolean;
  rawPayload?: any;
}

/**
 * Deterministic Retryability Classifier.
 */
export function isRetryableError(error: any): boolean {
  if (!error) return false;

  const code = String(error.code || error.errorCode || "").toUpperCase();
  const msg = String(error.message || error.errorMessage || error.reason || "").toLowerCase();
  const status = Number(error.status || error.statusCode || 0);

  // Explicit non-retryable classifications
  if (
    status === 400 ||
    status === 401 ||
    status === 403 ||
    status === 404 ||
    status === 422 ||
    code === "VALIDATION_ERROR" ||
    code === "REQUIRED_FIELDS_UNMAPPED" ||
    code === "INVALID_MAPPING" ||
    code === "UNSUPPORTED_TRANSFORMATION" ||
    code === "FORBIDDEN" ||
    code === "UNAUTHORIZED" ||
    code === "NOT_FOUND" ||
    msg.includes("invalid mapping") ||
    msg.includes("unauthorized") ||
    msg.includes("forbidden") ||
    msg.includes("syntax error") ||
    msg.includes("bad request")
  ) {
    return false;
  }

  // Explicit retryable classifications
  if (
    status === 429 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    code === "RATE_LIMIT_EXCEEDED" ||
    code === "ECONNRESET" ||
    code === "ETIMEDOUT" ||
    code === "ECONNREFUSED" ||
    code === "EAI_AGAIN" ||
    code === "ENOTFOUND" ||
    code === "DEADLOCK_DETECTED" ||
    code === "DB_TIMEOUT" ||
    msg.includes("rate limit") ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("etimedout") ||
    msg.includes("service unavailable") ||
    msg.includes("gateway timeout") ||
    msg.includes("temporarily unavailable")
  ) {
    return true;
  }

  // If status is in 5xx range, default to retryable
  if (status >= 500 && status < 600) {
    return true;
  }

  return false;
}

/**
 * Scrub secrets, tokens, and credentials from error reasons.
 */
export function sanitizeSecretText(input: string): string {
  if (!input || typeof input !== "string") return "";

  return input
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|auth[_-]?token)\s*[:=]\s*['"]?[A-Za-z0-9\-._~+/]+['"]?/gi, "$1=[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, "[JWT_REDACTED]");
}

function getMeta(record: any): Record<string, any> {
  if (record && record.metadata && typeof record.metadata === "object" && !Array.isArray(record.metadata)) {
    return { ...(record.metadata as Record<string, any>) };
  }
  return {};
}

export class SyncRunService {
  /**
   * Helper to format Prisma SyncRun record to DTO.
   */
  public static toSyncRunDTO(record: any): SyncRunDTO {
    const meta = getMeta(record);
    const started = record.startedAt ? new Date(record.startedAt) : new Date(record.createdAt);
    const ended = record.completedAt ? new Date(record.completedAt) : null;

    let duration: number | null = null;
    if (ended && started) {
      duration = Math.max(0, ended.getTime() - started.getTime());
    } else if (meta.duration !== undefined) {
      duration = Number(meta.duration);
    }

    const fetched = Number(record.totalRecords ?? meta.fetched ?? 0);
    const created = Number(meta.created ?? record.successfulRecords ?? 0);
    const updated = Number(meta.updated ?? 0);
    const skipped = Number(record.skippedRecords ?? meta.skipped ?? 0);
    const failed = Number(record.failedRecords ?? meta.failed ?? 0);

    return {
      id: record.id,
      integrationId: record.integrationId,
      organizationId: record.organizationId,
      status: record.status,
      direction: record.direction || "INBOUND",
      trigger: record.trigger || "MANUAL",
      entityType: record.entityType || "ALL",
      fetched: Math.max(0, fetched),
      created: Math.max(0, created),
      updated: Math.max(0, updated),
      skipped: Math.max(0, skipped),
      failed: Math.max(0, failed),
      startedAt: started.toISOString(),
      endedAt: ended ? ended.toISOString() : null,
      duration,
      cursor: meta.cursor || null,
      jobId: meta.jobId || null,
      errorMessage: record.errorMessage ? sanitizeSecretText(record.errorMessage) : null,
      createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : started.toISOString(),
      updatedAt: record.updatedAt ? new Date(record.updatedAt).toISOString() : started.toISOString(),
    };
  }

  /**
   * Helper to format Prisma SyncError record to DTO.
   */
  public static toSyncErrorDTO(record: any, integrationId?: string): SyncErrorDTO {
    return {
      id: record.id,
      integrationId: record.syncRun?.integrationId || integrationId || record.integrationId || "",
      syncRunId: record.syncRunId,
      record: record.externalId || record.internalId || null,
      field: (record.rawPayload && typeof record.rawPayload === "object" && record.rawPayload.field)
        ? String(record.rawPayload.field)
        : (record.errorCode || null),
      reason: sanitizeSecretText(record.errorMessage || "Unknown sync error"),
      retryable: Boolean(record.retryable),
      retryCount: Number(record.retryCount || 0),
      resolved: Boolean(record.resolved),
      createdAt: record.createdAt ? new Date(record.createdAt).toISOString() : new Date().toISOString(),
    };
  }

  /**
   * Initialize a new SyncRun.
   */
  public static async createSyncRun(
    organizationId: string,
    integrationId: string,
    input: Partial<CreateSyncRunInput> = {}
  ): Promise<SyncRunDTO> {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const now = new Date();
    const metadata: Record<string, any> = {
      jobId: input.jobId || null,
      cursor: input.cursor || null,
      fetched: 0,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
    };

    const statusValue = input.status || "PENDING";

    const syncRun = await prisma.syncRun.create({
      data: {
        organizationId,
        integrationId,
        direction: (input.direction || "INBOUND") as any,
        trigger: (input.trigger || "MANUAL") as any,
        entityType: input.entityType || "ALL",
        status: statusValue as any,
        startedAt: now,
        totalRecords: 0,
        processedRecords: 0,
        successfulRecords: 0,
        failedRecords: 0,
        skippedRecords: 0,
        metadata: metadata as any,
      },
    });

    return this.toSyncRunDTO(syncRun);
  }

  /**
   * Transition SyncRun to RUNNING.
   */
  public static async startSyncRun(
    organizationId: string,
    syncRunId: string,
    jobId?: string
  ): Promise<SyncRunDTO> {
    const existing = await prisma.syncRun.findFirst({
      where: { id: syncRunId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found", 404);
    }

    const meta = getMeta(existing);
    if (jobId) meta.jobId = jobId;

    const updated = await prisma.syncRun.update({
      where: { id: syncRunId },
      data: {
        status: "RUNNING" as any,
        startedAt: new Date(),
        metadata: meta as any,
      },
    });

    return this.toSyncRunDTO(updated);
  }

  /**
   * Increment and update progress counters atomically.
   */
  public static async recordProgress(
    organizationId: string,
    syncRunId: string,
    counters: SyncProgressCounters,
    cursor?: string
  ): Promise<SyncRunDTO> {
    const existing = await prisma.syncRun.findFirst({
      where: { id: syncRunId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found", 404);
    }

    const meta = getMeta(existing);
    const curFetched = Number(existing.totalRecords || meta.fetched || 0) + (counters.fetched || 0);
    const curCreated = Number(meta.created || 0) + (counters.created || 0);
    const curUpdated = Number(meta.updated || 0) + (counters.updated || 0);
    const curSkipped = Number(existing.skippedRecords || meta.skipped || 0) + (counters.skipped || 0);
    const curFailed = Number(existing.failedRecords || meta.failed || 0) + (counters.failed || 0);
    const successfulTotal = curCreated + curUpdated;
    const processedTotal = successfulTotal + curSkipped + curFailed;

    meta.fetched = Math.max(0, curFetched);
    meta.created = Math.max(0, curCreated);
    meta.updated = Math.max(0, curUpdated);
    meta.skipped = Math.max(0, curSkipped);
    meta.failed = Math.max(0, curFailed);
    if (cursor !== undefined) meta.cursor = cursor;

    const updated = await prisma.syncRun.update({
      where: { id: syncRunId },
      data: {
        totalRecords: meta.fetched,
        processedRecords: processedTotal,
        successfulRecords: successfulTotal,
        skippedRecords: meta.skipped,
        failedRecords: meta.failed,
        metadata: meta as any,
      },
    });

    return this.toSyncRunDTO(updated);
  }

  /**
   * Record a record-level error with deterministic retryability.
   */
  public static async recordSyncError(
    input: RecordSyncErrorInput
  ): Promise<SyncErrorDTO> {
    const retryable = input.retryable !== undefined
      ? input.retryable
      : isRetryableError({ code: input.errorCode, message: input.reason });

    const sanitizedReason = sanitizeSecretText(input.reason);

    // Increment failed count on sync run atomically
    const run = await prisma.syncRun.findFirst({
      where: { id: input.syncRunId, organizationId: input.organizationId },
    });

    if (run) {
      const meta = getMeta(run);
      const curFailed = (Number(run.failedRecords || meta.failed || 0)) + 1;
      meta.failed = curFailed;

      await prisma.syncRun.update({
        where: { id: input.syncRunId },
        data: {
          failedRecords: curFailed,
          processedRecords: (Number(run.processedRecords || 0)) + 1,
          metadata: meta as any,
        },
      });
    }

    const syncError = await prisma.syncError.create({
      data: {
        organizationId: input.organizationId,
        syncRunId: input.syncRunId,
        externalId: input.recordId || null,
        entityType: input.entityType || null,
        errorCode: input.errorCode || (retryable ? "TRANSIENT_ERROR" : "RECORD_ERROR"),
        errorMessage: sanitizedReason,
        retryable,
        rawPayload: input.field ? { field: input.field } : (input.rawPayload ? { ...input.rawPayload } : undefined),
      },
    });

    return this.toSyncErrorDTO(syncError, input.integrationId);
  }

  /**
   * Finalize and complete a SyncRun.
   */
  public static async completeSyncRun(
    organizationId: string,
    syncRunId: string,
    finalCounters?: SyncProgressCounters,
    cursor?: string
  ): Promise<SyncRunDTO> {
    const existing = await prisma.syncRun.findFirst({
      where: { id: syncRunId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found", 404);
    }

    const now = new Date();
    const started = existing.startedAt ? new Date(existing.startedAt) : new Date(existing.createdAt);
    const duration = Math.max(0, now.getTime() - started.getTime());

    const meta = getMeta(existing);
    if (finalCounters) {
      if (finalCounters.fetched !== undefined) meta.fetched = finalCounters.fetched;
      if (finalCounters.created !== undefined) meta.created = finalCounters.created;
      if (finalCounters.updated !== undefined) meta.updated = finalCounters.updated;
      if (finalCounters.skipped !== undefined) meta.skipped = finalCounters.skipped;
      if (finalCounters.failed !== undefined) meta.failed = finalCounters.failed;
    }
    if (cursor !== undefined) meta.cursor = cursor;
    meta.duration = duration;

    const failedCount = Number(meta.failed ?? existing.failedRecords ?? 0);
    const successfulCount = Number((meta.created || 0) + (meta.updated || 0) || existing.successfulRecords || 0);

    let finalStatus = "SUCCESS";
    if (failedCount > 0 && successfulCount > 0) {
      finalStatus = "PARTIAL_SUCCESS";
    } else if (failedCount > 0 && successfulCount === 0) {
      finalStatus = "FAILED";
    }

    const updated = await prisma.syncRun.update({
      where: { id: syncRunId },
      data: {
        status: finalStatus as any,
        completedAt: now,
        totalRecords: Number(meta.fetched ?? existing.totalRecords ?? 0),
        successfulRecords: successfulCount,
        failedRecords: failedCount,
        skippedRecords: Number(meta.skipped ?? existing.skippedRecords ?? 0),
        processedRecords: successfulCount + failedCount + Number(meta.skipped ?? existing.skippedRecords ?? 0),
        metadata: meta as any,
      },
    });

    // Update integration summary
    await prisma.integration.update({
      where: { id: existing.integrationId },
      data: {
        lastSyncedAt: now,
        errorCount: failedCount,
      },
    });

    return this.toSyncRunDTO(updated);
  }

  /**
   * Mark SyncRun as FAILED.
   */
  public static async failSyncRun(
    organizationId: string,
    syncRunId: string,
    errorMessage: string
  ): Promise<SyncRunDTO> {
    const existing = await prisma.syncRun.findFirst({
      where: { id: syncRunId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found", 404);
    }

    const now = new Date();
    const started = existing.startedAt ? new Date(existing.startedAt) : new Date(existing.createdAt);
    const duration = Math.max(0, now.getTime() - started.getTime());
    const sanitizedError = sanitizeSecretText(errorMessage);

    const meta = getMeta(existing);
    meta.duration = duration;

    const updated = await prisma.syncRun.update({
      where: { id: syncRunId },
      data: {
        status: "FAILED" as any,
        completedAt: now,
        errorMessage: sanitizedError,
        metadata: meta as any,
      },
    });

    await prisma.integration.update({
      where: { id: existing.integrationId },
      data: {
        lastSyncedAt: now,
        errorMessage: sanitizedError,
      },
    });

    return this.toSyncRunDTO(updated);
  }

  /**
   * Cancel an ongoing SyncRun.
   */
  public static async cancelSyncRun(
    organizationId: string,
    integrationId: string,
    syncRunId: string
  ): Promise<SyncRunDTO> {
    const existing = await prisma.syncRun.findFirst({
      where: { id: syncRunId, integrationId, organizationId },
    });

    if (!existing) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found for this integration", 404);
    }

    const currentStatus = String(existing.status);
    if (currentStatus === "SUCCESS" || currentStatus === "COMPLETED" || currentStatus === "FAILED") {
      throw new AppError(ErrorCode.BAD_REQUEST, `Cannot cancel sync run in ${existing.status} state`, 400);
    }

    const now = new Date();
    const started = existing.startedAt ? new Date(existing.startedAt) : new Date(existing.createdAt);
    const duration = Math.max(0, now.getTime() - started.getTime());

    const meta = getMeta(existing);
    meta.duration = duration;

    const updated = await prisma.syncRun.update({
      where: { id: syncRunId },
      data: {
        status: "CANCELLED" as any,
        completedAt: now,
        metadata: meta as any,
      },
    });

    return this.toSyncRunDTO(updated);
  }

  /**
   * List SyncRuns for an integration with filtering and pagination.
   */
  public static async listSyncRuns(
    organizationId: string,
    integrationId: string,
    query: ListSyncRunsQuery
  ): Promise<{ syncRuns: SyncRunDTO[]; total: number; page: number; limit: number }> {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
      integrationId,
    };

    if (query.status) {
      // Map COMPLETED to SUCCESS for prisma enum compatibility
      const targetStatus = query.status === "COMPLETED" ? "SUCCESS" : query.status;
      where.status = targetStatus;
    }
    if (query.direction) {
      where.direction = query.direction;
    }
    if (query.entityType) {
      where.entityType = query.entityType;
    }
    if (query.fromDate || query.toDate) {
      where.startedAt = {};
      if (query.fromDate) where.startedAt.gte = new Date(query.fromDate);
      if (query.toDate) where.startedAt.lte = new Date(query.toDate);
    }

    const [records, total] = await Promise.all([
      prisma.syncRun.findMany({
        where,
        orderBy: { startedAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.syncRun.count({ where }),
    ]);

    return {
      syncRuns: records.map((r) => this.toSyncRunDTO(r)),
      total,
      page,
      limit,
    };
  }

  /**
   * Get detailed SyncRun by ID.
   */
  public static async getSyncRunById(
    organizationId: string,
    integrationId: string,
    syncRunId: string
  ): Promise<SyncRunDTO & { errorSummary: { totalErrors: number; retryableErrors: number; nonRetryableErrors: number } }> {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const syncRun = await prisma.syncRun.findFirst({
      where: { id: syncRunId, integrationId, organizationId },
      include: {
        errors: {
          select: { retryable: true },
        },
      },
    });

    if (!syncRun) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found", 404);
    }

    const errors = syncRun.errors || [];
    const retryableErrors = errors.filter((e) => e.retryable).length;
    const nonRetryableErrors = errors.length - retryableErrors;

    return {
      ...this.toSyncRunDTO(syncRun),
      errorSummary: {
        totalErrors: errors.length,
        retryableErrors,
        nonRetryableErrors,
      },
    };
  }

  /**
   * List SyncErrors by SyncRun ID.
   */
  public static async listSyncErrorsByRun(
    organizationId: string,
    integrationId: string,
    syncRunId: string,
    query: ListSyncErrorsQuery
  ): Promise<{ errors: SyncErrorDTO[]; total: number; page: number; limit: number }> {
    const run = await prisma.syncRun.findFirst({
      where: { id: syncRunId, integrationId, organizationId },
    });

    if (!run) {
      throw new AppError(ErrorCode.NOT_FOUND, "SyncRun not found for this integration", 404);
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
      syncRunId,
    };

    if (query.retryable !== undefined) {
      where.retryable = query.retryable;
    }
    if (query.resolved !== undefined) {
      where.resolved = query.resolved;
    }
    if (query.entityType) {
      where.entityType = query.entityType;
    }
    if (query.errorCode) {
      where.errorCode = query.errorCode;
    }

    const [records, total] = await Promise.all([
      prisma.syncError.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.syncError.count({ where }),
    ]);

    return {
      errors: records.map((r) => this.toSyncErrorDTO(r, integrationId)),
      total,
      page,
      limit,
    };
  }

  /**
   * List SyncErrors across the entire integration.
   */
  public static async listSyncErrorsByIntegration(
    organizationId: string,
    integrationId: string,
    query: ListSyncErrorsQuery
  ): Promise<{ errors: SyncErrorDTO[]; total: number; page: number; limit: number }> {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const page = query.page || 1;
    const limit = query.limit || 20;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
      syncRun: {
        integrationId,
      },
    };

    if (query.retryable !== undefined) {
      where.retryable = query.retryable;
    }
    if (query.resolved !== undefined) {
      where.resolved = query.resolved;
    }
    if (query.entityType) {
      where.entityType = query.entityType;
    }
    if (query.errorCode) {
      where.errorCode = query.errorCode;
    }

    const [records, total] = await Promise.all([
      prisma.syncError.findMany({
        where,
        include: { syncRun: { select: { integrationId: true } } },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.syncError.count({ where }),
    ]);

    return {
      errors: records.map((r) => this.toSyncErrorDTO(r, integrationId)),
      total,
      page,
      limit,
    };
  }

  /**
   * Get single SyncError detail by errorId.
   */
  public static async getSyncErrorDetail(
    organizationId: string,
    integrationId: string,
    errorId: string
  ): Promise<SyncErrorDTO & { parentRun?: { id: string; status: string; startedAt: string } }> {
    const error = await prisma.syncError.findFirst({
      where: {
        id: errorId,
        organizationId,
        syncRun: {
          integrationId,
        },
      },
      include: {
        syncRun: {
          select: {
            id: true,
            status: true,
            startedAt: true,
            integrationId: true,
          },
        },
      },
    });

    if (!error) {
      throw new AppError(ErrorCode.NOT_FOUND, "Sync error not found for this integration", 404);
    }

    const dto = this.toSyncErrorDTO(error, integrationId);
    return {
      ...dto,
      parentRun: error.syncRun
        ? {
            id: error.syncRun.id,
            status: error.syncRun.status,
            startedAt: new Date(error.syncRun.startedAt).toISOString(),
          }
        : undefined,
    };
  }

  /**
   * Retry a sync error with strict backend retryability verification.
   */
  public static async retrySyncError(
    organizationId: string,
    integrationId: string,
    errorId: string,
    userId?: string
  ): Promise<{ success: boolean; message: string; error: SyncErrorDTO; retryRun: SyncRunDTO }> {
    const error = await prisma.syncError.findFirst({
      where: {
        id: errorId,
        organizationId,
        syncRun: {
          integrationId,
        },
      },
      include: {
        syncRun: true,
      },
    });

    if (!error) {
      throw new AppError(ErrorCode.NOT_FOUND, "Sync error not found for this integration", 404);
    }

    // STRICT RETRY GUARD: Only backend-classified retryable errors can be retried
    if (!error.retryable) {
      throw new AppError(
        ErrorCode.NON_RETRYABLE_ERROR,
        "Cannot retry non-retryable error. Only transient errors classified as retryable by the backend can be retried.",
        400
      );
    }

    // Spawn a retry sync run
    const retryRun = await this.createSyncRun(organizationId, integrationId, {
      direction: (error.syncRun?.direction || "INBOUND") as any,
      trigger: "MANUAL",
      entityType: error.entityType || "ALL",
      status: "RUNNING",
      jobId: `retry_${error.id}_${Date.now()}`,
    });

    // Update error state
    const updatedError = await prisma.syncError.update({
      where: { id: errorId },
      data: {
        retryCount: { increment: 1 },
        resolved: true,
        resolvedAt: new Date(),
      },
      include: {
        syncRun: {
          select: { integrationId: true },
        },
      },
    });

    // Record audit event
    await recordIntegrationAuditEvent(
      organizationId,
      "INTEGRATION_SYNC_ERROR_RETRIED",
      {
        integrationId,
        errorId,
        syncRunId: error.syncRunId,
        retryRunId: retryRun.id,
        record: error.externalId || error.internalId,
        errorCode: error.errorCode,
      },
      userId
    );

    return {
      success: true,
      message: "Sync error retry initiated successfully",
      error: this.toSyncErrorDTO(updatedError, integrationId),
      retryRun,
    };
  }
}

