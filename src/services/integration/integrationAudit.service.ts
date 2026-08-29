// ────────────────────────────────────────────────────────────────────────────
// integrationAudit.service.ts — Audit History & Sync Monitoring Service (D7)
// ────────────────────────────────────────────────────────────────────────────
//
// Provides paginated, filterable access to SyncRun and SyncError records.
// Consumed by the Integration Dashboard frontend (Moulika's team).
// ────────────────────────────────────────────────────────────────────────────

import { Prisma, SyncStatus, SyncDirection, SyncTrigger } from "@prisma/client";
import { prisma } from "../../lib/prisma";

// ── Shared Types ────────────────────────────────────────────────────────────

export interface PaginationParams {
  page: number;
  limit: number;
}

export interface PaginatedResult<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ── Sync Logs (SyncRun) ─────────────────────────────────────────────────────

export interface SyncLogFilters {
  organizationId: string;
  integrationId?: string;
  status?: SyncStatus;
  direction?: SyncDirection;
  trigger?: SyncTrigger;
  entityType?: string;
  startDate?: Date;
  endDate?: Date;
}

/**
 * Fetches paginated SyncRun records with optional filtering.
 * Results are ordered by `startedAt` descending (most recent first).
 */
export async function getSyncLogs(
  filters: SyncLogFilters,
  pagination: PaginationParams,
): Promise<PaginatedResult<Prisma.SyncRunGetPayload<{ include: { integration: { select: { id: true; name: true; provider: true } } } }>>> {
  const { page, limit } = pagination;
  const skip = (page - 1) * limit;

  const where: Prisma.SyncRunWhereInput = {
    organizationId: filters.organizationId,
  };

  if (filters.integrationId) {
    where.integrationId = filters.integrationId;
  }
  if (filters.status) {
    where.status = filters.status;
  }
  if (filters.direction) {
    where.direction = filters.direction;
  }
  if (filters.trigger) {
    where.trigger = filters.trigger;
  }
  if (filters.entityType) {
    where.entityType = filters.entityType;
  }
  if (filters.startDate || filters.endDate) {
    where.startedAt = {};
    if (filters.startDate) {
      (where.startedAt as Prisma.DateTimeFilter).gte = filters.startDate;
    }
    if (filters.endDate) {
      (where.startedAt as Prisma.DateTimeFilter).lte = filters.endDate;
    }
  }

  const [data, total] = await Promise.all([
    prisma.syncRun.findMany({
      where,
      include: {
        integration: {
          select: { id: true, name: true, provider: true },
        },
      },
      orderBy: { startedAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.syncRun.count({ where }),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}

// ── Sync Errors (SyncError) ─────────────────────────────────────────────────

export interface SyncErrorFilters {
  organizationId: string;
  syncRunId?: string;
  integrationId?: string;
  errorCode?: string;
  entityType?: string;
  resolved?: boolean;
  retryable?: boolean;
  startDate?: Date;
  endDate?: Date;
}

/**
 * Fetches paginated SyncError records with optional filtering.
 * Results are ordered by `createdAt` descending (most recent first).
 */
export async function getSyncErrors(
  filters: SyncErrorFilters,
  pagination: PaginationParams,
): Promise<PaginatedResult<Prisma.SyncErrorGetPayload<{ include: { syncRun: { select: { id: true; entityType: true; status: true; integrationId: true } } } }>>> {
  const { page, limit } = pagination;
  const skip = (page - 1) * limit;

  const where: Prisma.SyncErrorWhereInput = {
    organizationId: filters.organizationId,
  };

  if (filters.syncRunId) {
    where.syncRunId = filters.syncRunId;
  }
  if (filters.integrationId) {
    where.syncRun = { integrationId: filters.integrationId };
  }
  if (filters.errorCode) {
    where.errorCode = filters.errorCode;
  }
  if (filters.entityType) {
    where.entityType = filters.entityType;
  }
  if (typeof filters.resolved === "boolean") {
    where.resolved = filters.resolved;
  }
  if (typeof filters.retryable === "boolean") {
    where.retryable = filters.retryable;
  }
  if (filters.startDate || filters.endDate) {
    where.createdAt = {};
    if (filters.startDate) {
      (where.createdAt as Prisma.DateTimeFilter).gte = filters.startDate;
    }
    if (filters.endDate) {
      (where.createdAt as Prisma.DateTimeFilter).lte = filters.endDate;
    }
  }

  const [data, total] = await Promise.all([
    prisma.syncError.findMany({
      where,
      include: {
        syncRun: {
          select: { id: true, entityType: true, status: true, integrationId: true },
        },
      },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.syncError.count({ where }),
  ]);

  return {
    data,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  };
}
