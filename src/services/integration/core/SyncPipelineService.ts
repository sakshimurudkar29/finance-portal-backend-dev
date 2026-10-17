// ────────────────────────────────────────────────────────────────────────────
// SyncPipelineService.ts — Batch Upsert Pipeline with Partial Failure Tolerance
// ────────────────────────────────────────────────────────────────────────────
//
// This is the central orchestrator for Phase 3 of the Universal Integration
// Engine. It receives normalized data from the GenericRestConnector's
// PaginatedFetchResult and safely persists it into the Lead model.
//
// Pipeline stages:
//   1. Data Normalization  — Transform raw API records into NormalizedLead shape
//   2. Deduplication       — Partition records into create vs update sets
//   3. Batch Upsert        — Process in configurable chunks using $transaction
//   4. Result Aggregation  — Collect successes, failures, and timing metrics
//
// Enterprise constraints enforced:
//   • IDEMPOTENCY:              Upserts on `externalId` — never P2002 errors
//   • BATCH PROCESSING:         Chunks of N records via prisma.$transaction
//   • PARTIAL FAILURE TOLERANCE: Malformed records are logged and skipped
//   • NO Promise.all OVER MASSIVE ARRAYS: Sequential batch processing
// ────────────────────────────────────────────────────────────────────────────

import { Prisma, LeadStatus, LeadActivityType } from "@prisma/client";
import { prisma } from "../../../lib/prisma";
import { logger } from "../../../shared/logger";
import { AppError, ErrorCode } from "../../../shared/error";

import type { PaginatedFetchResult } from "../GenericRestConnector";
import {
  DeduplicationService,
  deduplicationService,
  type Deduplicatable,
  type MatchedRecord,
} from "./DeduplicationService";

// ────────────────────────────────────────────────────────────────────────────
// 1. Types — Normalized Lead & Sync Results
// ────────────────────────────────────────────────────────────────────────────

/**
 * The canonical normalized shape for a lead record entering the sync pipeline.
 * Connectors must transform their raw API responses into this shape before
 * handing off to the pipeline.
 *
 * This is the contract between "data extraction" and "data persistence".
 */
export interface NormalizedLead extends Deduplicatable {
  /** Unique ID from the external source (e.g. "hubspot_12345", "sf_00Q...") */
  externalId: string;
  /** Full name of the lead */
  name:       string;
  /** Phone number (nullable) */
  phone?:     string | null;
  /** Email address (nullable) */
  email?:     string | null;
  /** Company or organization name (nullable) */
  company?:   string | null;
  /** City or location (nullable) */
  city?:      string | null;
  /** Lead source identifier (e.g. "hubspot", "salesforce", "zoho") */
  source:     string;
  /** Lead status — defaults to NEW if not provided */
  status?:    LeadStatus;
}

/**
 * Error details for a single record that failed during sync.
 * Captures enough context to debug without exposing sensitive data.
 */
export interface SyncError {
  /** The externalId of the failed record (or "unknown" if parsing failed) */
  externalId: string;
  /** Human-readable error message */
  message:    string;
  /** The stage where the failure occurred */
  stage:      "normalization" | "validation" | "upsert";
}

/**
 * Detailed result of a single batch within the pipeline.
 */
export interface BatchResult {
  /** Number of records successfully created */
  created: number;
  /** Number of records successfully updated */
  updated: number;
  /** Number of records that failed in this batch */
  failed:  number;
  /** Errors for individual failed records */
  errors:  SyncError[];
}

/**
 * The top-level result envelope returned by `executeSyncPipeline()`.
 * Contains full audit information about the sync operation.
 */
export interface SyncPipelineResult {
  /** Total records received from the external API */
  totalReceived:     number;
  /** Records that passed normalization and validation */
  totalNormalized:   number;
  /** Intra-batch duplicates removed by the DeduplicationService */
  duplicatesRemoved: number;
  /** Records successfully created */
  totalCreated:      number;
  /** Records successfully updated */
  totalUpdated:      number;
  /** Records that failed at any stage */
  totalFailed:       number;
  /** All individual sync errors (capped for safety) */
  errors:            SyncError[];
  /** Number of database batch transactions executed */
  batchesProcessed:  number;
  /** Total wall-clock time for the entire pipeline */
  totalDurationMs:   number;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. Configuration
// ────────────────────────────────────────────────────────────────────────────

export interface SyncPipelineConfig {
  /**
   * Number of records per batch transaction.
   * Default: 50. Tune based on average record size and DB capacity.
   */
  batchSize: number;
  /**
   * Maximum number of errors to collect before the entire pipeline
   * is considered a catastrophic failure and aborts.
   * Default: 500 — prevents unbounded error accumulation.
   */
  maxErrors: number;
  /**
   * Whether to create LeadActivity audit records for each upsert.
   * Default: true. Disable for high-throughput bulk imports where
   * audit trail is less critical.
   */
  createActivityLog: boolean;
}

const DEFAULT_CONFIG: SyncPipelineConfig = {
  batchSize:         50,
  maxErrors:         500,
  createActivityLog: true,
};

// ────────────────────────────────────────────────────────────────────────────
// 3. Normalization Transformer Type
// ────────────────────────────────────────────────────────────────────────────

/**
 * A function that transforms a single raw API record into a NormalizedLead.
 * Returns `null` if the record is malformed and should be skipped.
 *
 * Connectors implement this per-provider (e.g. HubSpot, Salesforce, Zoho).
 */
export type RecordNormalizer<TRaw = unknown> = (
  raw: TRaw,
  index: number,
) => NormalizedLead | null;

// ────────────────────────────────────────────────────────────────────────────
// 4. SyncPipelineService
// ────────────────────────────────────────────────────────────────────────────

export class SyncPipelineService {
  private readonly config: SyncPipelineConfig;
  private readonly dedupService: DeduplicationService;

  constructor(
    config?: Partial<SyncPipelineConfig>,
    dedupService?: DeduplicationService,
  ) {
    this.config      = { ...DEFAULT_CONFIG, ...config };
    this.dedupService = dedupService ?? deduplicationService;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Public API: Execute Full Sync Pipeline
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Execute the complete sync pipeline for a batch of raw records.
   *
   * Pipeline:
   *   1. Normalize raw records using the provided transformer
   *   2. Validate normalized records (require externalId + name)
   *   3. Deduplicate against the database (bulk partition)
   *   4. Batch upsert in chunks via prisma.$transaction
   *   5. Aggregate and return results
   *
   * @param fetchResult     - The PaginatedFetchResult from GenericRestConnector
   * @param normalizer      - Provider-specific record transformer
   * @param organizationId  - Target organization for the lead records
   * @param sourceSystem    - Identifier for the source system (e.g. "hubspot")
   * @returns SyncPipelineResult with full audit trail
   */
  async executeSyncPipeline<TRaw = unknown>(
    fetchResult:    PaginatedFetchResult<TRaw>,
    normalizer:     RecordNormalizer<TRaw>,
    organizationId: string,
    sourceSystem:   string,
  ): Promise<SyncPipelineResult> {
    const pipelineStart = Date.now();
    const allErrors: SyncError[] = [];
    let totalCreated = 0;
    let totalUpdated = 0;
    let batchesProcessed = 0;

    const { records } = fetchResult;

    logger.info(
      {
        organizationId,
        sourceSystem,
        rawRecordCount: records.length,
        batchSize:      this.config.batchSize,
      },
      "Starting sync pipeline",
    );

    // ── Stage 1: Normalize ──────────────────────────────────────────
    const { normalized, normalizationErrors } = this.normalizeRecords(
      records,
      normalizer,
      sourceSystem,
    );

    allErrors.push(...normalizationErrors);

    if (normalized.length === 0) {
      logger.warn(
        { organizationId, sourceSystem, errors: normalizationErrors.length },
        "Sync pipeline received 0 valid records after normalization — nothing to sync",
      );

      return {
        totalReceived:     records.length,
        totalNormalized:   0,
        duplicatesRemoved: 0,
        totalCreated:      0,
        totalUpdated:      0,
        totalFailed:       normalizationErrors.length,
        errors:            allErrors,
        batchesProcessed:  0,
        totalDurationMs:   Date.now() - pipelineStart,
      };
    }

    // ── Stage 2: Validate ───────────────────────────────────────────
    const { valid, validationErrors } = this.validateRecords(normalized);
    allErrors.push(...validationErrors);

    if (valid.length === 0) {
      logger.warn(
        { organizationId, sourceSystem, errors: allErrors.length },
        "Sync pipeline: all records failed validation — nothing to sync",
      );

      return {
        totalReceived:     records.length,
        totalNormalized:   normalized.length,
        duplicatesRemoved: 0,
        totalCreated:      0,
        totalUpdated:      0,
        totalFailed:       allErrors.length,
        errors:            allErrors,
        batchesProcessed:  0,
        totalDurationMs:   Date.now() - pipelineStart,
      };
    }

    // ── Stage 3: Deduplicate ────────────────────────────────────────
    const dedupResult = await this.dedupService.partition(valid, organizationId);

    logger.info(
      {
        organizationId,
        sourceSystem,
        toCreate:          dedupResult.toCreate.length,
        toUpdate:          dedupResult.toUpdate.length,
        duplicatesRemoved: dedupResult.duplicatesRemoved,
        queryDurationMs:   dedupResult.queryDurationMs,
      },
      "Deduplication complete — beginning batch upsert",
    );

    // ── Stage 4: Batch Upsert (Creates) ─────────────────────────────
    const createBatches = this.chunkArray(dedupResult.toCreate, this.config.batchSize);

    for (const batch of createBatches) {
      // Check error ceiling
      if (allErrors.length >= this.config.maxErrors) {
        logger.error(
          { organizationId, sourceSystem, errorCount: allErrors.length },
          "Sync pipeline ABORTED — maximum error threshold exceeded",
        );
        break;
      }

      const batchResult = await this.processCreateBatch(
        batch,
        organizationId,
        sourceSystem,
      );

      totalCreated += batchResult.created;
      allErrors.push(...batchResult.errors);
      batchesProcessed++;
    }

    // ── Stage 5: Batch Upsert (Updates) ─────────────────────────────
    const updateBatches = this.chunkArray(dedupResult.toUpdate, this.config.batchSize);

    for (const batch of updateBatches) {
      // Check error ceiling
      if (allErrors.length >= this.config.maxErrors) {
        logger.error(
          { organizationId, sourceSystem, errorCount: allErrors.length },
          "Sync pipeline ABORTED — maximum error threshold exceeded",
        );
        break;
      }

      const batchResult = await this.processUpdateBatch(
        batch,
        sourceSystem,
      );

      totalUpdated += batchResult.updated;
      allErrors.push(...batchResult.errors);
      batchesProcessed++;
    }

    // ── Stage 6: Aggregate Results ──────────────────────────────────
    const totalDurationMs = Date.now() - pipelineStart;

    const result: SyncPipelineResult = {
      totalReceived:     records.length,
      totalNormalized:   normalized.length,
      duplicatesRemoved: dedupResult.duplicatesRemoved,
      totalCreated,
      totalUpdated,
      totalFailed:       allErrors.length,
      errors:            allErrors.slice(0, this.config.maxErrors),
      batchesProcessed,
      totalDurationMs,
    };

    logger.info(
      {
        organizationId,
        sourceSystem,
        ...result,
        // Don't log the full errors array — it can be enormous
        errors: undefined,
        errorCount: result.errors.length,
      },
      "Sync pipeline complete",
    );

    return result;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Normalization Stage
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Transform raw API records into NormalizedLead shape.
   * Records that fail normalization are logged and skipped.
   */
  private normalizeRecords<TRaw>(
    records:    TRaw[],
    normalizer: RecordNormalizer<TRaw>,
    sourceSystem: string,
  ): { normalized: NormalizedLead[]; normalizationErrors: SyncError[] } {
    const normalized: NormalizedLead[] = [];
    const normalizationErrors: SyncError[] = [];

    for (let i = 0; i < records.length; i++) {
      try {
        const result = normalizer(records[i], i);

        if (result === null) {
          normalizationErrors.push({
            externalId: "unknown",
            message:    `Record at index ${i} returned null from normalizer — skipped`,
            stage:      "normalization",
          });

          logger.debug(
            { sourceSystem, index: i },
            "Normalizer returned null for record — skipping",
          );
          continue;
        }

        normalized.push(result);
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown normalization error";

        normalizationErrors.push({
          externalId: "unknown",
          message:    `Record at index ${i}: ${message}`,
          stage:      "normalization",
        });

        logger.warn(
          { sourceSystem, index: i, err },
          "Record failed normalization — skipping",
        );
      }
    }

    return { normalized, normalizationErrors };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Validation Stage
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Validate that normalized records have the required fields for persistence.
   * This is a safety net — normalizers SHOULD produce valid records, but
   * we enforce invariants here to avoid database errors.
   */
  private validateRecords(
    records: NormalizedLead[],
  ): { valid: NormalizedLead[]; validationErrors: SyncError[] } {
    const valid: NormalizedLead[] = [];
    const validationErrors: SyncError[] = [];

    for (const record of records) {
      const issues: string[] = [];

      if (!record.externalId || typeof record.externalId !== "string" || record.externalId.trim().length === 0) {
        issues.push("missing or empty externalId");
      }

      if (!record.name || typeof record.name !== "string" || record.name.trim().length === 0) {
        issues.push("missing or empty name");
      }

      if (!record.source || typeof record.source !== "string" || record.source.trim().length === 0) {
        issues.push("missing or empty source");
      }

      if (issues.length > 0) {
        validationErrors.push({
          externalId: record.externalId ?? "unknown",
          message:    `Validation failed: ${issues.join(", ")}`,
          stage:      "validation",
        });

        logger.debug(
          { externalId: record.externalId, issues },
          "Record failed validation — skipping",
        );
        continue;
      }

      valid.push(record);
    }

    if (validationErrors.length > 0) {
      logger.warn(
        { failedCount: validationErrors.length, passedCount: valid.length },
        "Some records failed validation",
      );
    }

    return { valid, validationErrors };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Batch Create (Transactional)
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Process a batch of NEW records via prisma.$transaction.
   *
   * Each record in the batch is wrapped in an individual try/catch so a
   * single malformed record doesn't abort the entire transaction.
   *
   * Uses `prisma.lead.upsert()` even for "creates" as a safety net —
   * if a race condition caused the record to be created between the
   * deduplication query and this write, the upsert gracefully updates
   * instead of crashing with P2002.
   */
  private async processCreateBatch(
    batch:          NormalizedLead[],
    organizationId: string,
    sourceSystem:   string,
  ): Promise<BatchResult> {
    let created = 0;
    const errors: SyncError[] = [];

    try {
      await prisma.$transaction(async (tx) => {
        for (const record of batch) {
          try {
            await tx.lead.upsert({
              where: {
                organizationId_externalId: {
                  organizationId,
                  externalId: record.externalId,
                },
              },
              create: {
                externalId:     record.externalId,
                organizationId,
                name:           record.name,
                phone:          record.phone ?? null,
                email:          record.email ?? null,
                company:        record.company ?? null,
                city:           record.city ?? null,
                source:         record.source,
                status:         record.status ?? LeadStatus.NEW,
              },
              update: {
                name:    record.name,
                phone:   record.phone ?? null,
                email:   record.email ?? null,
                company: record.company ?? null,
                city:    record.city ?? null,
                source:  record.source,
              },
            });

            // Optionally create audit trail
            if (this.config.createActivityLog) {
              try {
                // Look up the lead we just upserted to get its ID for the activity
                const upsertedLead = await tx.lead.findUnique({
                  where: {
                    organizationId_externalId: {
                      organizationId,
                      externalId: record.externalId,
                    },
                  },
                  select: { id: true },
                });

                if (upsertedLead) {
                  await tx.leadActivity.create({
                    data: {
                      leadId:  upsertedLead.id,
                      type:    LeadActivityType.CREATED,
                      message: `Lead synced from ${sourceSystem} (${record.externalId})`,
                      metadata: {
                        source:     sourceSystem,
                        externalId: record.externalId,
                        syncAction: "created",
                      } satisfies Record<string, unknown>,
                    },
                  });
                }
              } catch (activityErr) {
                // Activity logging is non-critical — log and continue
                logger.debug(
                  { err: activityErr, externalId: record.externalId },
                  "Failed to create activity log for synced lead — continuing",
                );
              }
            }

            created++;
          } catch (err) {
            const message = err instanceof Error ? err.message : "Unknown upsert error";

            errors.push({
              externalId: record.externalId,
              message,
              stage:      "upsert",
            });

            logger.warn(
              { externalId: record.externalId, err },
              "Record failed during create batch upsert — skipping",
            );
          }
        }
      }, {
        // Transaction options — generous timeout for large batches
        timeout:        30_000,
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      });
    } catch (txErr) {
      // If the entire transaction fails (e.g. connection lost), mark all
      // remaining records as failed
      logger.error(
        { err: txErr, batchSize: batch.length },
        "Entire create batch transaction failed",
      );

      for (const record of batch) {
        // Only add errors for records we haven't already processed
        if (!errors.some((e) => e.externalId === record.externalId)) {
          errors.push({
            externalId: record.externalId,
            message:    `Transaction-level failure: ${txErr instanceof Error ? txErr.message : "Unknown"}`,
            stage:      "upsert",
          });
        }
      }

      // Reset created count since the transaction rolled back
      created = 0;
    }

    logger.debug(
      { created, failed: errors.length, batchSize: batch.length },
      "Create batch processed",
    );

    return { created, updated: 0, failed: errors.length, errors };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Batch Update (Transactional)
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Process a batch of EXISTING records via prisma.$transaction.
   *
   * Uses targeted `update()` by internal ID (from deduplication) for
   * maximum efficiency. Falls back to upsert if the internal ID
   * reference becomes stale (race condition safety).
   */
  private async processUpdateBatch(
    batch:        MatchedRecord<NormalizedLead>[],
    sourceSystem: string,
  ): Promise<BatchResult> {
    let updated = 0;
    const errors: SyncError[] = [];

    try {
      await prisma.$transaction(async (tx) => {
        for (const { record, existingId } of batch) {
          try {
            await tx.lead.update({
              where: { id: existingId },
              data: {
                name:    record.name,
                phone:   record.phone ?? null,
                email:   record.email ?? null,
                company: record.company ?? null,
                city:    record.city ?? null,
                source:  record.source,
              },
            });

            // Optionally create audit trail
            if (this.config.createActivityLog) {
              try {
                await tx.leadActivity.create({
                  data: {
                    leadId:  existingId,
                    type:    LeadActivityType.UPDATED,
                    message: `Lead updated from ${sourceSystem} sync (${record.externalId})`,
                    metadata: {
                      source:     sourceSystem,
                      externalId: record.externalId,
                      syncAction: "updated",
                    } satisfies Record<string, unknown>,
                  },
                });
              } catch (activityErr) {
                logger.debug(
                  { err: activityErr, externalId: record.externalId },
                  "Failed to create activity log for updated lead — continuing",
                );
              }
            }

            updated++;
          } catch (err) {
            // If the targeted update fails (e.g. record was deleted between
            // deduplication and now), fall back to upsert
            if (
              err instanceof Prisma.PrismaClientKnownRequestError &&
              err.code === "P2025" // Record not found
            ) {
              try {
                const targetOrgId =
                  (
                    await tx.lead.findFirst({
                      where: { id: existingId },
                      select: { organizationId: true },
                    })
                  )?.organizationId ?? "";

                await tx.lead.upsert({
                  where: {
                    organizationId_externalId: {
                      organizationId: targetOrgId,
                      externalId: record.externalId,
                    },
                  },
                  create: {
                    externalId:     record.externalId,
                    organizationId: targetOrgId,
                    name:           record.name,
                    phone:          record.phone ?? null,
                    email:          record.email ?? null,
                    company:        record.company ?? null,
                    city:           record.city ?? null,
                    source:         record.source,
                    status:         record.status ?? LeadStatus.NEW,
                  },
                  update: {
                    name:    record.name,
                    phone:   record.phone ?? null,
                    email:   record.email ?? null,
                    company: record.company ?? null,
                    city:    record.city ?? null,
                    source:  record.source,
                  },
                });

                updated++;
                continue;
              } catch (fallbackErr) {
                // Fallback also failed — log and continue
                logger.warn(
                  { externalId: record.externalId, err: fallbackErr },
                  "Fallback upsert also failed for stale record",
                );
              }
            }

            const message = err instanceof Error ? err.message : "Unknown update error";

            errors.push({
              externalId: record.externalId,
              message,
              stage:      "upsert",
            });

            logger.warn(
              { externalId: record.externalId, existingId, err },
              "Record failed during update batch — skipping",
            );
          }
        }
      }, {
        timeout:        30_000,
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      });
    } catch (txErr) {
      logger.error(
        { err: txErr, batchSize: batch.length },
        "Entire update batch transaction failed",
      );

      for (const { record } of batch) {
        if (!errors.some((e) => e.externalId === record.externalId)) {
          errors.push({
            externalId: record.externalId,
            message:    `Transaction-level failure: ${txErr instanceof Error ? txErr.message : "Unknown"}`,
            stage:      "upsert",
          });
        }
      }

      updated = 0;
    }

    logger.debug(
      { updated, failed: errors.length, batchSize: batch.length },
      "Update batch processed",
    );

    return { created: 0, updated, failed: errors.length, errors };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Utility
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Split an array into chunks of at most `size` elements.
   */
  private chunkArray<T>(array: T[], size: number): T[][] {
    if (size <= 0) throw new AppError(ErrorCode.VALIDATION_ERROR, "Chunk size must be > 0", 400);
    if (array.length === 0) return [];

    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 5. Singleton Export
// ────────────────────────────────────────────────────────────────────────────

/**
 * Pre-instantiated singleton with default configuration.
 * The class is also exported directly for DI / testing scenarios.
 */
export const syncPipelineService = new SyncPipelineService();
