// ────────────────────────────────────────────────────────────────────────────
// queue.service.ts — BullMQ Sync Worker & Queue (D10)
// ────────────────────────────────────────────────────────────────────────────
//
// Provides the background job infrastructure for integration syncs.
//
// Architecture:
//   Queue (integration-sync)  ← Jobs added by the /sync/start endpoint
//   Worker                    ← Processes jobs sequentially per integration
//
// Job processing pipeline:
//   1. Load Integration + Credential from Prisma
//   2. Construct GenericRestConnector with stored config
//   3. Fetch records via paginated API calls
//   4. Apply transformation rules from IntegrationMapping
//   5. Persist via SyncPipelineService (batch upsert with dedup)
//   6. Record SyncRun audit trail (PENDING → RUNNING → SUCCESS/FAILED)
//
// Redis connection:
//   Reads REDIS_URL env var, falls back to localhost:6379.
//   The Queue is always created (needed by the route to enqueue jobs).
//   The Worker only starts when NODE_ENV !== "test".
// ────────────────────────────────────────────────────────────────────────────

let BullMQModule: any = null;
try {
  BullMQModule = require("bullmq");
} catch {
  // bullmq not installed or optional in test mode
}

const Queue = BullMQModule?.Queue || (class DummyQueue {} as any);
const Worker = BullMQModule?.Worker || (class DummyWorker {} as any);
type Job<T = any> = any;
type Queue<T = any> = any;
type Worker<T = any> = any;
import { prisma } from "../../lib/prisma";
import { logger } from "../../shared/logger";
import {
  GenericRestConnector,
  type GenericRestConnectorOptions,
} from "./GenericRestConnector";
import {
  syncPipelineService,
  type NormalizedLead,
  type RecordNormalizer,
} from "./core/SyncPipelineService";
import { applyTransformations, type TransformRule } from "./transformation.service";
import type { Credential } from "./core/IConnector";
import type { PaginationConfig } from "./core/PaginationStrategy";

// ── Types ───────────────────────────────────────────────────────────────────

/**
 * The data payload attached to each BullMQ job.
 */
export interface SyncJobData {
  /** ID of the Integration record to sync */
  integrationId: string;
  /** Organization that owns the integration */
  organizationId: string;
  /** User who triggered the sync (audit trail) */
  userId: string;
  /** The entity type to sync (e.g. "contacts", "deals") */
  entityType: string;
}

/**
 * Shape of the `config` JSON column stored on the Integration model.
 * This drives the GenericRestConnector construction.
 */
interface StoredIntegrationConfig {
  connectorId: string;
  displayName: string;
  baseUrl: string;
  defaultTimeoutMs?: number;
  pagination: PaginationConfig;
  dataPath?: string;
  testEndpoint: {
    path: string;
    method?: "GET" | "POST";
    headers?: Record<string, string>;
    params?: Record<string, string | number | boolean>;
  };
  fetchLimits?: {
    maxPages?: number;
    maxRecords?: number;
    interPageDelayMs?: number;
  };
  /** The API endpoint path used during sync (e.g. "/crm/v3/objects/contacts") */
  syncEndpointPath: string;
}

// ── Redis Connection ────────────────────────────────────────────────────────

function parseRedisConnection(): {
  host: string;
  port: number;
  password?: string;
  maxRetriesPerRequest: null;
  enableReadyCheck: boolean;
  connectTimeout: number;
  tls?: { rejectUnauthorized: boolean };
} {
  const redisUrl = process.env.REDIS_URL;

  let host = "127.0.0.1";
  let port = 6379;
  let password: string | undefined;

  if (redisUrl) {
    try {
      const url = new URL(redisUrl);
      host = url.hostname || "localhost";
      port = Number(url.port) || 6379;
      password = url.password || undefined;
    } catch {
      logger.warn(
        { redisUrl },
        "Failed to parse REDIS_URL, falling back to localhost:6379",
      );
    }
  }

  return {
    host,
    port,
    ...(password ? { password } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 5_000,
    tls: redisUrl?.startsWith("rediss://")
      ? { rejectUnauthorized: false }
      : undefined,
  };
}

const redisConnection = parseRedisConnection();

// ── Queue ───────────────────────────────────────────────────────────────────

export const SYNC_QUEUE_NAME = "integration-sync";

/**
 * Lazy-initialized Queue singleton.
 * Avoids connecting to Redis at module-load time which blocks tests and
 * causes the "Enqueuing..." hang when Redis is unreachable.
 */
let _syncQueue: Queue<SyncJobData> | null = null;

export function getSyncQueue(): Queue<SyncJobData> {
  if (!_syncQueue) {
    if (process.env.NODE_ENV === "test") {
      throw new Error("SyncQueue is not available in test environment");
    }
    _syncQueue = new (Queue as any)(SYNC_QUEUE_NAME, {
      connection: redisConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: "exponential",
          delay: 5_000,
        },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    });
    logger.info(
      { queue: SYNC_QUEUE_NAME, redis: redisConnection },
      "SyncQueue initialized (lazy)",
    );
  }
  return _syncQueue;
}

/** @deprecated Use getSyncQueue() — kept for backward compatibility */
export const syncQueue = process.env.NODE_ENV !== "test"
  ? new Proxy({} as Queue<SyncJobData>, {
      get(_target, prop, receiver) {
        return Reflect.get(getSyncQueue(), prop, receiver);
      },
    })
  : ({} as Queue<SyncJobData>);

// ── Default Record Normalizer ───────────────────────────────────────────────

/**
 * Generic record normalizer that maps common field names from raw API
 * records into the NormalizedLead shape. Connectors with known schemas
 * (e.g. HubSpot) have their own normalizers; this handles the "CUSTOM_API"
 * and other generic providers.
 */
function createGenericNormalizer(
  source: string,
  transformRules: TransformRule[],
): RecordNormalizer {
  return (raw: unknown, index: number): NormalizedLead | null => {
    if (!raw || typeof raw !== "object") {
      logger.warn({ index }, "Raw record is not an object — skipping");
      return null;
    }

    const record = raw as Record<string, unknown>;

    // Extract common fields with fallbacks
    const id =
      record.id ?? record.externalId ?? record.external_id ?? record.Id;
    if (!id || typeof id !== "string") {
      logger.warn({ index }, "Record missing usable ID — skipping");
      return null;
    }

    // Name assembly: try common field patterns
    const firstName = String(
      record.firstName ?? record.firstname ?? record.first_name ?? "",
    ).trim();
    const lastName = String(
      record.lastName ?? record.lastname ?? record.last_name ?? "",
    ).trim();
    let name = [firstName, lastName].filter(Boolean).join(" ");
    if (!name) {
      name = String(record.name ?? record.Name ?? record.fullName ?? "").trim();
    }
    if (!name) {
      logger.warn({ index, id }, "Record has no usable name — skipping");
      return null;
    }

    // Apply transformation rules to the name field
    if (transformRules.length > 0) {
      const result = applyTransformations(name, transformRules);
      name = String(result.transformedValue);
    }

    const externalId = `${source}_${id}`;

    return {
      externalId,
      name,
      email:
        typeof record.email === "string"
          ? record.email.trim() || null
          : null,
      phone:
        typeof record.phone === "string"
          ? record.phone.trim() || null
          : null,
      company:
        typeof record.company === "string"
          ? record.company.trim() || null
          : null,
      city:
        typeof record.city === "string"
          ? record.city.trim() || null
          : null,
      source,
    };
  };
}

// ── Worker Processor ────────────────────────────────────────────────────────

async function processSyncJob(job: Job<SyncJobData>): Promise<void> {
  const { integrationId, organizationId, userId, entityType } = job.data;
  const jobLogPrefix = `[SyncJob ${job.id}]`;

  logger.info(
    { jobId: job.id, integrationId, organizationId, entityType },
    `${jobLogPrefix} Starting sync job`,
  );

  // ── 1. Create SyncRun audit record ──────────────────────────────────────
  const syncRun = await prisma.syncRun.create({
    data: {
      organizationId,
      integrationId,
      entityType,
      direction: "INBOUND",
      trigger: "MANUAL",
      status: "RUNNING",
      startedAt: new Date(),
      metadata: { jobId: job.id, triggeredBy: userId },
    },
  });

  try {
    // ── 2. Load Integration + Credential ────────────────────────────────
    const integration = await prisma.integration.findUnique({
      where: { id: integrationId },
      include: {
        credentials: {
          where: { isActive: true },
          take: 1,
          orderBy: { lastUsedAt: "desc" },
        },
        mappings: {
          where: { isActive: true, sourceEntity: entityType },
          take: 1,
        },
      },
    });

    if (!integration) {
      throw new Error(`Integration ${integrationId} not found`);
    }

    if (!integration.enabled || integration.status !== "ACTIVE") {
      throw new Error(
        `Integration ${integrationId} is not active (status=${integration.status}, enabled=${integration.enabled})`,
      );
    }

    if (integration.organizationId !== organizationId) {
      throw new Error(
        `Integration ${integrationId} does not belong to organization ${organizationId}`,
      );
    }

    const credential = integration.credentials[0];
    if (!credential) {
      throw new Error(
        `No active credential found for integration ${integrationId}`,
      );
    }

    const storedConfig = integration.config as unknown as StoredIntegrationConfig | null;
    if (!storedConfig || !storedConfig.baseUrl) {
      throw new Error(
        `Integration ${integrationId} has no valid connector config`,
      );
    }

    // ── 3. Build Credential object from DB fields ───────────────────────
    const connectorCredential = buildCredential(credential);

    // ── 4. Construct GenericRestConnector ────────────────────────────────
    const connectorOptions: GenericRestConnectorOptions = {
      config: {
        connectorId: storedConfig.connectorId,
        displayName: storedConfig.displayName,
        baseUrl: storedConfig.baseUrl,
        defaultTimeoutMs: storedConfig.defaultTimeoutMs ?? 30_000,
        credential: connectorCredential,
      },
      pagination: storedConfig.pagination,
      dataPath: storedConfig.dataPath,
      testEndpoint: {
        ...storedConfig.testEndpoint,
        method: storedConfig.testEndpoint.method ?? "GET",
      },
      fetchLimits: storedConfig.fetchLimits,
    };

    const connector = new GenericRestConnector(connectorOptions);

    // ── 5. Fetch records from external API ──────────────────────────────
    await job.updateProgress(10);
    logger.info(
      { jobId: job.id, endpoint: storedConfig.syncEndpointPath },
      `${jobLogPrefix} Fetching records from external API`,
    );

    const fetchResult = await connector.fetchRecords(
      storedConfig.syncEndpointPath,
    );

    await job.updateProgress(50);
    logger.info(
      {
        jobId: job.id,
        totalFetched: fetchResult.totalFetched,
        pages: fetchResult.pagesRequested,
      },
      `${jobLogPrefix} Fetch complete`,
    );

    // ── 6. Load transformation rules from mapping ───────────────────────
    const mapping = integration.mappings[0];
    const transformRules: TransformRule[] =
      mapping?.transformRules
        ? (mapping.transformRules as unknown as TransformRule[])
        : [];

    // ── 7. Run through SyncPipeline ─────────────────────────────────────
    const source = integration.provider.toLowerCase();
    const normalizer = createGenericNormalizer(source, transformRules);

    const pipelineResult = await syncPipelineService.executeSyncPipeline(
      fetchResult,
      normalizer,
      organizationId,
      source,
    );

    await job.updateProgress(90);

    // ── 8. Update SyncRun with results ──────────────────────────────────
    const hasErrors = pipelineResult.totalFailed > 0;

    await prisma.syncRun.update({
      where: { id: syncRun.id },
      data: {
        status: hasErrors ? "PARTIAL_SUCCESS" : "SUCCESS",
        completedAt: new Date(),
        totalRecords: pipelineResult.totalReceived,
        processedRecords:
          pipelineResult.totalCreated + pipelineResult.totalUpdated,
        successfulRecords:
          pipelineResult.totalCreated + pipelineResult.totalUpdated,
        failedRecords: pipelineResult.totalFailed,
        skippedRecords:
          pipelineResult.duplicatesRemoved,
        metadata: {
          jobId: job.id,
          triggeredBy: userId,
          fetchDurationMs: fetchResult.totalDurationMs,
          pipelineDurationMs: pipelineResult.totalDurationMs,
          batchesProcessed: pipelineResult.batchesProcessed,
          truncated: fetchResult.truncated,
        },
      },
    });

    // ── 9. Update Integration lastSyncedAt ──────────────────────────────
    await prisma.integration.update({
      where: { id: integrationId },
      data: {
        lastSyncedAt: new Date(),
        errorMessage: null,
        errorCount: 0,
      },
    });

    await job.updateProgress(100);
    logger.info(
      {
        jobId: job.id,
        syncRunId: syncRun.id,
        created: pipelineResult.totalCreated,
        updated: pipelineResult.totalUpdated,
        failed: pipelineResult.totalFailed,
      },
      `${jobLogPrefix} Sync job completed successfully`,
    );
  } catch (error) {
    // ── Handle failure ──────────────────────────────────────────────────
    const errorMessage =
      error instanceof Error ? error.message : "Unknown sync error";

    logger.error(
      { jobId: job.id, syncRunId: syncRun.id, error: errorMessage },
      `${jobLogPrefix} Sync job failed`,
    );

    await prisma.syncRun.update({
      where: { id: syncRun.id },
      data: {
        status: "FAILED",
        completedAt: new Date(),
        errorMessage,
        metadata: {
          jobId: job.id,
          triggeredBy: userId,
          failureReason: errorMessage,
        },
      },
    });

    await prisma.integration.update({
      where: { id: integrationId },
      data: {
        errorMessage,
        errorCount: { increment: 1 },
      },
    });

    // Re-throw so BullMQ marks the job as failed and triggers retry
    throw error;
  }
}

// ── Credential Builder ──────────────────────────────────────────────────────

/**
 * Maps a Prisma IntegrationCredential row into the engine's Credential
 * discriminated union. The authType stored in Prisma uses SCREAMING_SNAKE
 * (e.g. "OAUTH2"), while the engine uses lowercase (e.g. "oauth2").
 */
function buildCredential(
  cred: {
    authType: string;
    encryptedApiKey?: string | null;
    encryptedAccessToken?: string | null;
    encryptedRefreshToken?: string | null;
    tokenExpiresAt?: Date | null;
    clientId?: string | null;
    clientSecret?: string | null;
    metadata?: unknown;
  },
): Credential {
  switch (cred.authType) {
    case "OAUTH2":
      return {
        authType: "oauth2" as const,
        accessToken: cred.encryptedAccessToken ?? "",
        refreshToken: cred.encryptedRefreshToken ?? "",
        tokenUrl: (cred.metadata as Record<string, string>)?.tokenUrl ?? "",
        clientId: cred.clientId ?? "",
        clientSecret: cred.clientSecret ?? "",
        expiresAt: cred.tokenExpiresAt?.toISOString() ?? new Date().toISOString(),
      };
    case "API_KEY":
      return {
        authType: "api_key" as const,
        keyName: (cred.metadata as Record<string, string>)?.keyName ?? "X-Api-Key",
        keyValue: cred.encryptedApiKey ?? "",
        placement: ((cred.metadata as Record<string, string>)?.placement as "header" | "query") ?? "header",
      };
    case "BEARER_TOKEN":
      return {
        authType: "bearer" as const,
        token: cred.encryptedAccessToken ?? cred.encryptedApiKey ?? "",
      };
    case "BASIC_AUTH":
      return {
        authType: "basic" as const,
        username: (cred.metadata as Record<string, string>)?.username ?? "",
        password: cred.encryptedApiKey ?? "",
      };
    default:
      return { authType: "none" as const };
  }
}

// ── Worker Initialization ───────────────────────────────────────────────────

let syncWorker: Worker<SyncJobData> | null = null;

if (process.env.NODE_ENV !== "test") {
  syncWorker = new (Worker as any)(
    SYNC_QUEUE_NAME,
    processSyncJob,
    {
      connection: redisConnection,
      concurrency: 2,
      limiter: {
        max: 5,
        duration: 60_000,
      },
    },
  );

  syncWorker?.on("completed", (job: any) => {
    logger.info(
      { jobId: job.id, integrationId: job.data.integrationId },
      "Sync worker: job completed",
    );
  });

  syncWorker?.on("failed", (job: any, error: any) => {
    logger.error(
      { jobId: job?.id, error: error?.message },
      "Sync worker: job failed",
    );
  });

  syncWorker?.on("error", (error: any) => {
    // Connection errors are expected when Redis is not available locally.
    // Log and continue — the worker will auto-reconnect when Redis comes up.
    logger.error(
      { error: error?.message },
      "Sync worker: connection error",
    );
  });

  logger.info(
    { queue: SYNC_QUEUE_NAME, concurrency: 2 },
    "SyncWorker listening for jobs",
  );
}

// ── Graceful Shutdown ───────────────────────────────────────────────────────

/**
 * Close the queue and worker connections cleanly.
 * Call this during application shutdown to drain in-flight jobs.
 */
export async function closeSyncQueue(): Promise<void> {
  if (syncWorker) {
    await syncWorker.close();
    logger.info("SyncWorker closed");
  }
  if (_syncQueue) {
    await _syncQueue.close();
    logger.info("SyncQueue closed");
  }
}
