// ────────────────────────────────────────────────────────────────────────────
// DeduplicationService.ts — Bulk Deduplication Engine
// ────────────────────────────────────────────────────────────────────────────
//
// Pre-flight deduplication layer that sits between the raw paginated fetch
// output and the SyncPipelineService's batch upsert loop.
//
// Purpose:
//   1. Accept an array of normalized records (each carrying an `externalId`)
//   2. Query the database IN BULK for all matching externalIds
//   3. Partition the input into two disjoint sets:
//        • toCreate — records with no existing database match
//        • toUpdate — records that already exist (carries the internal `id`)
//   4. Eliminate true duplicates WITHIN the incoming batch itself
//      (e.g. if the external API returns the same record twice across pages)
//
// Design invariants:
//   • Single bulk query — O(1) database round-trips regardless of batch size
//   • Pure partition logic — no writes, no side effects
//   • The SyncPipelineService decides HOW to write; this service decides WHAT
// ────────────────────────────────────────────────────────────────────────────

import { prisma } from "../../../lib/prisma";
import { logger } from "../../../shared/logger";

// ────────────────────────────────────────────────────────────────────────────
// 1. Types
// ────────────────────────────────────────────────────────────────────────────

/**
 * The minimum shape a record must have to participate in deduplication.
 * Concrete normalized types (NormalizedLead, etc.) extend this.
 */
export interface Deduplicatable {
  /** The unique identifier from the external source system */
  externalId: string;
}

/**
 * A record that has been matched to an existing database row.
 * Carries the internal Prisma `id` so the caller can issue a targeted update.
 */
export interface MatchedRecord<T extends Deduplicatable> {
  /** The incoming normalized record */
  record: T;
  /** The internal Prisma ID of the existing row */
  existingId: string;
}

/**
 * The result of partitioning an incoming batch against the database.
 */
export interface DeduplicationResult<T extends Deduplicatable> {
  /** Records that do NOT exist in the database — safe to create */
  toCreate: T[];
  /** Records that already exist — should be updated (carries existing internal ID) */
  toUpdate: MatchedRecord<T>[];
  /** Number of intra-batch duplicates that were collapsed */
  duplicatesRemoved: number;
  /** Wall-clock time for the deduplication query */
  queryDurationMs: number;
}

// ────────────────────────────────────────────────────────────────────────────
// 2. DeduplicationService
// ────────────────────────────────────────────────────────────────────────────

export class DeduplicationService {
  /**
   * Maximum number of externalIds to send in a single `WHERE IN` clause.
   * PostgreSQL handles large IN lists well, but we chunk to avoid
   * exceeding max parameter limits on extreme datasets (65535 params).
   */
  private static readonly LOOKUP_CHUNK_SIZE = 5_000;

  /**
   * Partition an incoming batch of normalized records into create vs update sets.
   *
   * Pipeline:
   *   1. Deduplicate the incoming array by externalId (last-write-wins)
   *   2. Bulk-query the database for existing externalIds
   *   3. Partition into toCreate / toUpdate based on query results
   *
   * @param records        - Array of normalized records with externalId
   * @param organizationId - Scope the lookup to a specific organization
   * @returns DeduplicationResult with partitioned records and metadata
   */
  async partition<T extends Deduplicatable>(
    records: T[],
    organizationId: string,
  ): Promise<DeduplicationResult<T>> {
    const startTime = Date.now();

    if (records.length === 0) {
      return {
        toCreate:          [],
        toUpdate:          [],
        duplicatesRemoved: 0,
        queryDurationMs:   0,
      };
    }

    // ── Step 1: Intra-batch deduplication ─────────────────────────────
    // If the external API returned the same record on multiple pages,
    // keep only the LAST occurrence (most recent data wins).
    const { unique, duplicatesRemoved } = this.deduplicateIntraBatch(records);

    const externalIds = unique.map((r) => r.externalId);

    // ── Step 2: Bulk lookup against the database ──────────────────────
    const existingMap = await this.bulkLookup(externalIds, organizationId);

    // ── Step 3: Partition ─────────────────────────────────────────────
    const toCreate: T[] = [];
    const toUpdate: MatchedRecord<T>[] = [];

    for (const record of unique) {
      const existingId = existingMap.get(record.externalId);

      if (existingId) {
        toUpdate.push({ record, existingId });
      } else {
        toCreate.push(record);
      }
    }

    const queryDurationMs = Date.now() - startTime;

    logger.info(
      {
        organizationId,
        incoming:          records.length,
        duplicatesRemoved,
        uniqueRecords:     unique.length,
        toCreate:          toCreate.length,
        toUpdate:          toUpdate.length,
        queryDurationMs,
      },
      "Deduplication partition complete",
    );

    return { toCreate, toUpdate, duplicatesRemoved, queryDurationMs };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Intra-Batch Deduplication
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Remove duplicate externalIds within the incoming batch.
   * Uses a Map so the LAST occurrence wins (later pages may have fresher data).
   */
  private deduplicateIntraBatch<T extends Deduplicatable>(
    records: T[],
  ): { unique: T[]; duplicatesRemoved: number } {
    const seen = new Map<string, T>();

    for (const record of records) {
      seen.set(record.externalId, record);
    }

    const duplicatesRemoved = records.length - seen.size;

    if (duplicatesRemoved > 0) {
      logger.debug(
        { duplicatesRemoved, originalCount: records.length },
        "Removed intra-batch duplicates",
      );
    }

    return { unique: Array.from(seen.values()), duplicatesRemoved };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // Private: Bulk Database Lookup
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Query the Lead table for all matching externalIds within an organization.
   * Returns a Map of externalId → internal Prisma ID.
   *
   * Chunks the query to avoid exceeding PostgreSQL's parameter limit
   * on extremely large imports.
   */
  private async bulkLookup(
    externalIds: string[],
    organizationId: string,
  ): Promise<Map<string, string>> {
    const resultMap = new Map<string, string>();

    // Process in chunks to avoid parameter limit issues
    for (let i = 0; i < externalIds.length; i += DeduplicationService.LOOKUP_CHUNK_SIZE) {
      const chunk = externalIds.slice(i, i + DeduplicationService.LOOKUP_CHUNK_SIZE);

      const existingLeads = await prisma.lead.findMany({
        where: {
          organizationId,
          externalId: { in: chunk },
        },
        select: {
          id:         true,
          externalId: true,
        },
      });

      for (const lead of existingLeads) {
        if (lead.externalId) {
          resultMap.set(lead.externalId, lead.id);
        }
      }
    }

    logger.debug(
      {
        organizationId,
        queriedIds:  externalIds.length,
        matchedIds:  resultMap.size,
      },
      "Bulk deduplication lookup complete",
    );

    return resultMap;
  }
}

// ────────────────────────────────────────────────────────────────────────────
// 3. Singleton Export
// ────────────────────────────────────────────────────────────────────────────

/**
 * Pre-instantiated singleton for convenience.
 * The class is also exported directly for DI / testing scenarios.
 */
export const deduplicationService = new DeduplicationService();
