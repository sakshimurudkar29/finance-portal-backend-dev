// ────────────────────────────────────────────────────────────────────────────
// integrationLogsService.ts — D11 Operational Monitoring & Dashboard Stats
// ────────────────────────────────────────────────────────────────────────────
//
// Provides:
//   • getDashboardStats()  — aggregate sync statistics for the monitoring UI
//   • getSyncLogs()        — re-exports from D7 audit service (single import)
//   • getSyncErrors()      — re-exports from D7 audit service (single import)
//
// Consumed by: src/routes/integrationLogs.ts
// ────────────────────────────────────────────────────────────────────────────

import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";

// Re-export D7 audit functions so the route layer has a single import source.
export {
  getSyncLogs,
  getSyncErrors,
  type SyncLogFilters,
  type SyncErrorFilters,
  type PaginationParams,
  type PaginatedResult,
} from "./integrationAudit.service";

// ── Dashboard Stats ─────────────────────────────────────────────────────────

export interface DashboardStats {
  /** Total sync runs recorded for this organization. */
  totalRuns: number;
  /** Runs that completed with SUCCESS status. */
  totalSuccessful: number;
  /** Runs that completed with FAILED status. */
  totalFailed: number;
  /** Runs that completed with PARTIAL_SUCCESS status. */
  totalPartialSuccess: number;
  /** Runs currently in RUNNING status. */
  totalRunning: number;
  /** Runs in PENDING status. */
  totalPending: number;
  /** Runs that were CANCELLED. */
  totalCancelled: number;
  /** Aggregate count of individual SyncError records. */
  totalErrors: number;
  /** Unresolved error count (resolved = false). */
  unresolvedErrors: number;
  /** Number of distinct active integrations with at least one sync run. */
  activeIntegrations: number;
  /** Total records successfully synced across all runs. */
  totalRecordsSynced: number;
  /** Total records that failed across all runs. */
  totalRecordsFailed: number;
  /** Failure rate as a percentage (0-100). null when totalRuns is 0. */
  failureRate: number | null;
  /** ISO-8601 timestamp of the most recent sync run start. null if no runs. */
  lastSyncAt: string | null;
}

/**
 * Fetches aggregate dashboard statistics for an organization's integration
 * sync operations. Designed for the D11 monitoring dashboard.
 *
 * Optionally scoped to a single integration via `integrationId`.
 */
export async function getDashboardStats(
  organizationId: string,
  integrationId?: string,
): Promise<DashboardStats> {
  // Shared where clause for SyncRun queries
  const runWhere: Prisma.SyncRunWhereInput = { organizationId };
  if (integrationId) {
    runWhere.integrationId = integrationId;
  }

  // Shared where clause for SyncError queries
  const errorWhere: Prisma.SyncErrorWhereInput = { organizationId };
  if (integrationId) {
    errorWhere.syncRun = { integrationId };
  }

  const [
    totalRuns,
    totalSuccessful,
    totalFailed,
    totalPartialSuccess,
    totalRunning,
    totalPending,
    totalCancelled,
    totalErrors,
    unresolvedErrors,
    recordAggregates,
    activeIntegrationsResult,
    lastRun,
  ] = await Promise.all([
    // ── Run counts by status ────────────────────────────────────────────
    prisma.syncRun.count({ where: runWhere }),
    prisma.syncRun.count({ where: { ...runWhere, status: "SUCCESS" } }),
    prisma.syncRun.count({ where: { ...runWhere, status: "FAILED" } }),
    prisma.syncRun.count({ where: { ...runWhere, status: "PARTIAL_SUCCESS" } }),
    prisma.syncRun.count({ where: { ...runWhere, status: "RUNNING" } }),
    prisma.syncRun.count({ where: { ...runWhere, status: "PENDING" } }),
    prisma.syncRun.count({ where: { ...runWhere, status: "CANCELLED" } }),

    // ── Error aggregates ────────────────────────────────────────────────
    prisma.syncError.count({ where: errorWhere }),
    prisma.syncError.count({ where: { ...errorWhere, resolved: false } }),

    // ── Record-level aggregates ─────────────────────────────────────────
    prisma.syncRun.aggregate({
      where: runWhere,
      _sum: {
        successfulRecords: true,
        failedRecords: true,
      },
    }),

    // ── Distinct active integrations ────────────────────────────────────
    prisma.syncRun.groupBy({
      by: ["integrationId"],
      where: runWhere,
    }),

    // ── Last sync timestamp ─────────────────────────────────────────────
    prisma.syncRun.findFirst({
      where: runWhere,
      orderBy: { startedAt: "desc" },
      select: { startedAt: true },
    }),
  ]);

  const failureRate =
    totalRuns > 0
      ? Math.round((totalFailed / totalRuns) * 10000) / 100  // two decimal places
      : null;

  return {
    totalRuns,
    totalSuccessful,
    totalFailed,
    totalPartialSuccess,
    totalRunning,
    totalPending,
    totalCancelled,
    totalErrors,
    unresolvedErrors,
    activeIntegrations: activeIntegrationsResult.length,
    totalRecordsSynced: recordAggregates._sum.successfulRecords ?? 0,
    totalRecordsFailed: recordAggregates._sum.failedRecords ?? 0,
    failureRate,
    lastSyncAt: lastRun?.startedAt?.toISOString() ?? null,
  };
}
