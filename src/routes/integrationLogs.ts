// ────────────────────────────────────────────────────────────────────────────
// integrationLogs.ts — Audit History, Error Monitoring & Dashboard Stats
//                       Routes (D7 + D11)
// ────────────────────────────────────────────────────────────────────────────
//
// GET /integrations/stats   — Aggregate dashboard statistics  (D11)
// GET /integrations/logs    — Paginated sync run history       (D7)
// GET /integrations/errors  — Paginated sync error records     (D7)
//
// Mounted at /integrations in app.ts, protected by requireAuth + requireOrganization.
// ────────────────────────────────────────────────────────────────────────────

import { Router, Request, Response, NextFunction } from "express";
import { SyncStatus, SyncDirection, SyncTrigger } from "@prisma/client";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import {
  getSyncLogs,
  getSyncErrors,
  getDashboardStats,
  type SyncLogFilters,
  type SyncErrorFilters,
} from "../services/integration/integrationLogsService";

export const integrationLogsRouter = Router();

// ── Helpers ─────────────────────────────────────────────────────────────────

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

function toDateOrUndefined(value: unknown): Date | undefined {
  if (!value || typeof value !== "string") return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function toEnumOrUndefined<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  if (!value || typeof value !== "string") return undefined;
  return allowed.includes(value as T) ? (value as T) : undefined;
}

// ── Enum value arrays for validation ────────────────────────────────────────

const SYNC_STATUSES: readonly SyncStatus[] = [
  "PENDING", "RUNNING", "SUCCESS", "PARTIAL_SUCCESS", "FAILED", "CANCELLED",
] as const;

const SYNC_DIRECTIONS: readonly SyncDirection[] = [
  "INBOUND", "OUTBOUND", "BIDIRECTIONAL",
] as const;

const SYNC_TRIGGERS: readonly SyncTrigger[] = [
  "MANUAL", "SCHEDULED", "WEBHOOK", "SYSTEM",
] as const;

// ────────────────────────────────────────────────────────────────────────────
// GET /stats — Aggregate Dashboard Statistics (D11)
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/stats:
 *   get:
 *     tags:
 *       - Integration Monitoring
 *     summary: Get aggregate dashboard statistics
 *     description: |
 *       Returns aggregate sync run and error statistics for the authenticated
 *       organization. Designed for the D11 operational monitoring dashboard.
 *       Optionally scoped to a single integration via the `integrationId` query
 *       parameter.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: integrationId
 *         schema:
 *           type: string
 *         description: Optional integration ID to scope stats to a single integration
 *     responses:
 *       200:
 *         description: Aggregate dashboard statistics
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required:
 *                 - success
 *                 - data
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   required:
 *                     - totalRuns
 *                     - totalSuccessful
 *                     - totalFailed
 *                     - totalPartialSuccess
 *                     - totalRunning
 *                     - totalPending
 *                     - totalCancelled
 *                     - totalErrors
 *                     - unresolvedErrors
 *                     - activeIntegrations
 *                     - totalRecordsSynced
 *                     - totalRecordsFailed
 *                     - failureRate
 *                     - lastSyncAt
 *                   properties:
 *                     totalRuns:
 *                       type: integer
 *                       description: Total sync runs recorded
 *                       example: 142
 *                     totalSuccessful:
 *                       type: integer
 *                       description: Runs completed with SUCCESS status
 *                       example: 120
 *                     totalFailed:
 *                       type: integer
 *                       description: Runs completed with FAILED status
 *                       example: 8
 *                     totalPartialSuccess:
 *                       type: integer
 *                       description: Runs completed with PARTIAL_SUCCESS status
 *                       example: 6
 *                     totalRunning:
 *                       type: integer
 *                       description: Runs currently in RUNNING status
 *                       example: 2
 *                     totalPending:
 *                       type: integer
 *                       description: Runs in PENDING status
 *                       example: 3
 *                     totalCancelled:
 *                       type: integer
 *                       description: Runs that were CANCELLED
 *                       example: 3
 *                     totalErrors:
 *                       type: integer
 *                       description: Total individual SyncError records
 *                       example: 24
 *                     unresolvedErrors:
 *                       type: integer
 *                       description: SyncError records with resolved = false
 *                       example: 12
 *                     activeIntegrations:
 *                       type: integer
 *                       description: Distinct integrations with at least one sync run
 *                       example: 5
 *                     totalRecordsSynced:
 *                       type: integer
 *                       description: Sum of successfulRecords across all runs
 *                       example: 14523
 *                     totalRecordsFailed:
 *                       type: integer
 *                       description: Sum of failedRecords across all runs
 *                       example: 87
 *                     failureRate:
 *                       type: number
 *                       format: float
 *                       nullable: true
 *                       description: Percentage of FAILED runs (0-100). null when totalRuns is 0
 *                       example: 5.63
 *                     lastSyncAt:
 *                       type: string
 *                       format: date-time
 *                       nullable: true
 *                       description: ISO-8601 timestamp of the most recent sync run start
 *                       example: "2026-09-01T10:30:00.000Z"
 *       401:
 *         description: Unauthorized — missing or invalid bearer token
 *       403:
 *         description: Organization context required
 */
integrationLogsRouter.get(
  "/stats",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required to view dashboard stats.",
          403,
        );
      }

      const integrationId =
        typeof req.query.integrationId === "string"
          ? req.query.integrationId
          : undefined;

      logger.debug(
        { organizationId, integrationId },
        "Fetching integration dashboard stats",
      );

      const stats = await getDashboardStats(organizationId, integrationId);

      res.status(200).json({
        success: true,
        data: stats,
      });
    } catch (error) {
      next(error);
    }
  },
);

// ────────────────────────────────────────────────────────────────────────────
// GET /logs — Sync Run History
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/logs:
 *   get:
 *     tags:
 *       - Integration Monitoring
 *     summary: List sync run history
 *     description: |
 *       Returns a paginated list of SyncRun records for the authenticated
 *       organization. Supports filtering by integration, status, direction,
 *       trigger type, entity type, and date range.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *           minimum: 1
 *         description: Page number (1-indexed)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           minimum: 1
 *           maximum: 100
 *         description: Number of records per page (max 100)
 *       - in: query
 *         name: integrationId
 *         schema:
 *           type: string
 *         description: Filter by specific integration ID
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *           enum: [PENDING, RUNNING, SUCCESS, PARTIAL_SUCCESS, FAILED, CANCELLED]
 *         description: Filter by sync run status
 *       - in: query
 *         name: direction
 *         schema:
 *           type: string
 *           enum: [INBOUND, OUTBOUND, BIDIRECTIONAL]
 *         description: Filter by sync direction
 *       - in: query
 *         name: trigger
 *         schema:
 *           type: string
 *           enum: [MANUAL, SCHEDULED, WEBHOOK, SYSTEM]
 *         description: Filter by sync trigger type
 *       - in: query
 *         name: entityType
 *         schema:
 *           type: string
 *         description: Filter by synced entity type (e.g., "contacts", "deals")
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter runs started on or after this ISO 8601 timestamp
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter runs started on or before this ISO 8601 timestamp
 *     responses:
 *       200:
 *         description: Paginated sync run records
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       organizationId:
 *                         type: string
 *                       integrationId:
 *                         type: string
 *                       entityType:
 *                         type: string
 *                       direction:
 *                         type: string
 *                         enum: [INBOUND, OUTBOUND, BIDIRECTIONAL]
 *                       trigger:
 *                         type: string
 *                         enum: [MANUAL, SCHEDULED, WEBHOOK, SYSTEM]
 *                       status:
 *                         type: string
 *                         enum: [PENDING, RUNNING, SUCCESS, PARTIAL_SUCCESS, FAILED, CANCELLED]
 *                       startedAt:
 *                         type: string
 *                         format: date-time
 *                       completedAt:
 *                         type: string
 *                         format: date-time
 *                         nullable: true
 *                       totalRecords:
 *                         type: integer
 *                       processedRecords:
 *                         type: integer
 *                       successfulRecords:
 *                         type: integer
 *                       failedRecords:
 *                         type: integer
 *                       skippedRecords:
 *                         type: integer
 *                       errorMessage:
 *                         type: string
 *                         nullable: true
 *                       metadata:
 *                         type: object
 *                         nullable: true
 *                       integration:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           name:
 *                             type: string
 *                           provider:
 *                             type: string
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       updatedAt:
 *                         type: string
 *                         format: date-time
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     total:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *       401:
 *         description: Unauthorized — missing or invalid bearer token
 *       403:
 *         description: Organization context required
 */
integrationLogsRouter.get(
  "/logs",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required to view sync logs.",
          403,
        );
      }

      const page = clampInt(req.query.page, 1, 10000, 1);
      const limit = clampInt(req.query.limit, 1, 100, 20);

      const filters: SyncLogFilters = {
        organizationId,
        integrationId: typeof req.query.integrationId === "string" ? req.query.integrationId : undefined,
        status: toEnumOrUndefined(req.query.status, SYNC_STATUSES),
        direction: toEnumOrUndefined(req.query.direction, SYNC_DIRECTIONS),
        trigger: toEnumOrUndefined(req.query.trigger, SYNC_TRIGGERS),
        entityType: typeof req.query.entityType === "string" ? req.query.entityType : undefined,
        startDate: toDateOrUndefined(req.query.startDate),
        endDate: toDateOrUndefined(req.query.endDate),
      };

      logger.debug(
        { organizationId, filters, page, limit },
        "Fetching sync run logs",
      );

      const result = await getSyncLogs(filters, { page, limit });

      res.status(200).json({
        success: true,
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },
);

// ────────────────────────────────────────────────────────────────────────────
// GET /errors — Sync Error Records
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/errors:
 *   get:
 *     tags:
 *       - Integration Monitoring
 *     summary: List sync error records
 *     description: |
 *       Returns a paginated list of SyncError records for the authenticated
 *       organization. Supports filtering by sync run, integration, error code,
 *       entity type, resolution status, and date range.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *           minimum: 1
 *         description: Page number (1-indexed)
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *           minimum: 1
 *           maximum: 100
 *         description: Number of records per page (max 100)
 *       - in: query
 *         name: syncRunId
 *         schema:
 *           type: string
 *         description: Filter errors from a specific sync run
 *       - in: query
 *         name: integrationId
 *         schema:
 *           type: string
 *         description: Filter by integration ID (via parent sync run)
 *       - in: query
 *         name: errorCode
 *         schema:
 *           type: string
 *         description: Filter by specific error code
 *       - in: query
 *         name: entityType
 *         schema:
 *           type: string
 *         description: Filter by entity type that caused the error
 *       - in: query
 *         name: resolved
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *         description: Filter by resolution status
 *       - in: query
 *         name: retryable
 *         schema:
 *           type: string
 *           enum: ["true", "false"]
 *         description: Filter by retryability
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter errors created on or after this ISO 8601 timestamp
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *           format: date-time
 *         description: Filter errors created on or before this ISO 8601 timestamp
 *     responses:
 *       200:
 *         description: Paginated sync error records
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       organizationId:
 *                         type: string
 *                       syncRunId:
 *                         type: string
 *                       externalId:
 *                         type: string
 *                         nullable: true
 *                       internalId:
 *                         type: string
 *                         nullable: true
 *                       entityType:
 *                         type: string
 *                         nullable: true
 *                       errorCode:
 *                         type: string
 *                         nullable: true
 *                       errorMessage:
 *                         type: string
 *                       errorStack:
 *                         type: string
 *                         nullable: true
 *                       rawPayload:
 *                         type: object
 *                         nullable: true
 *                       retryable:
 *                         type: boolean
 *                       retryCount:
 *                         type: integer
 *                       resolved:
 *                         type: boolean
 *                       resolvedAt:
 *                         type: string
 *                         format: date-time
 *                         nullable: true
 *                       syncRun:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           entityType:
 *                             type: string
 *                           status:
 *                             type: string
 *                           integrationId:
 *                             type: string
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       updatedAt:
 *                         type: string
 *                         format: date-time
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     page:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     total:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *       401:
 *         description: Unauthorized — missing or invalid bearer token
 *       403:
 *         description: Organization context required
 */
integrationLogsRouter.get(
  "/errors",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const organizationId = req.user?.organizationId;
      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required to view sync errors.",
          403,
        );
      }

      const page = clampInt(req.query.page, 1, 10000, 1);
      const limit = clampInt(req.query.limit, 1, 100, 20);

      const filters: SyncErrorFilters = {
        organizationId,
        syncRunId: typeof req.query.syncRunId === "string" ? req.query.syncRunId : undefined,
        integrationId: typeof req.query.integrationId === "string" ? req.query.integrationId : undefined,
        errorCode: typeof req.query.errorCode === "string" ? req.query.errorCode : undefined,
        entityType: typeof req.query.entityType === "string" ? req.query.entityType : undefined,
        resolved: req.query.resolved === "true" ? true : req.query.resolved === "false" ? false : undefined,
        retryable: req.query.retryable === "true" ? true : req.query.retryable === "false" ? false : undefined,
        startDate: toDateOrUndefined(req.query.startDate),
        endDate: toDateOrUndefined(req.query.endDate),
      };

      logger.debug(
        { organizationId, filters, page, limit },
        "Fetching sync error records",
      );

      const result = await getSyncErrors(filters, { page, limit });

      res.status(200).json({
        success: true,
        data: result.data,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },
);
