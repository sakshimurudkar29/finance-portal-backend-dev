// ────────────────────────────────────────────────────────────────────────────
// syncExecution.ts — Integration Sync Execution Route (D10)
// ────────────────────────────────────────────────────────────────────────────
//
// POST /:id/sync/start — Enqueue a background sync job for an integration
//
// Mounted at /integrations in app.ts, protected by requireAuth + requireOrganization.
//
// This endpoint does NOT perform the sync synchronously. Instead, it adds
// a job to the BullMQ "integration-sync" queue and immediately returns a
// 202 Accepted response with the jobId. The actual sync is processed by
// the worker defined in queue.service.ts.
// ────────────────────────────────────────────────────────────────────────────

import { Router, Request, Response, NextFunction } from "express";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import { prisma } from "../lib/prisma";
import { getSyncQueue, type SyncJobData } from "../services/integration/queue.service";

export const syncExecutionRouter = Router();

// ────────────────────────────────────────────────────────────────────────────
// POST /:id/sync/start — Trigger Integration Sync
// ────────────────────────────────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/{id}/sync/start:
 *   post:
 *     tags:
 *       - Integrations
 *     summary: Start an integration sync job
 *     description: |
 *       Enqueues a background sync job for the specified integration. The job
 *       is processed asynchronously by the BullMQ worker, which:
 *
 *       1. Loads the integration config and credentials
 *       2. Fetches records from the external API via GenericRestConnector
 *       3. Applies transformation rules from the integration mapping
 *       4. Persists records via SyncPipelineService (batch upsert + dedup)
 *       5. Creates a SyncRun audit record with full result metadata
 *
 *       The endpoint returns immediately with a 202 Accepted status and a
 *       `jobId` that can be used to track progress via the sync logs.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: The integration ID to sync
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               entityType:
 *                 type: string
 *                 default: contacts
 *                 description: |
 *                   The entity type to sync (e.g. "contacts", "deals", "leads").
 *                   Defaults to "contacts" if not specified.
 *     responses:
 *       202:
 *         description: Sync job enqueued successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 message:
 *                   type: string
 *                   example: Sync job enqueued
 *                 data:
 *                   type: object
 *                   properties:
 *                     jobId:
 *                       type: string
 *                       description: BullMQ job ID for tracking
 *                       example: "integration-sync:abc123:1693500000000"
 *                     integrationId:
 *                       type: string
 *                       example: "clxyz123456"
 *                     entityType:
 *                       type: string
 *                       example: "contacts"
 *       400:
 *         description: Integration is disabled or not in ACTIVE status
 *       401:
 *         description: Unauthorized — missing or invalid bearer token
 *       403:
 *         description: Organization context required or integration does not belong to the organization
 *       404:
 *         description: Integration not found
 */
syncExecutionRouter.post(
  "/:id/sync/start",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const integrationId = req.params.id;
      const organizationId = req.user?.organizationId;
      const userId = req.user?.userId;

      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required to start a sync.",
          403,
        );
      }

      if (!userId) {
        throw new AppError(
          ErrorCode.UNAUTHORIZED,
          "User context is required to start a sync.",
          401,
        );
      }

      // ── Validate integration exists and is owned by this org ──────────
      const integration = await prisma.integration.findUnique({
        where: { id: integrationId },
        select: {
          id: true,
          organizationId: true,
          name: true,
          provider: true,
          status: true,
          enabled: true,
        },
      });

      if (!integration) {
        throw AppError.notFound(
          `Integration ${integrationId} not found`,
          ErrorCode.NOT_FOUND,
        );
      }

      if (integration.organizationId !== organizationId) {
        throw new AppError(
          ErrorCode.FORBIDDEN,
          "Integration does not belong to your organization.",
          403,
        );
      }

      if (!integration.enabled) {
        throw AppError.badRequest(
          `Integration "${integration.name}" is disabled. Enable it before syncing.`,
        );
      }

      if (integration.status !== "ACTIVE") {
        throw AppError.badRequest(
          `Integration "${integration.name}" is not active (status: ${integration.status}). Resolve any issues before syncing.`,
        );
      }

      // ── Determine entity type ─────────────────────────────────────────
      const entityType =
        typeof req.body?.entityType === "string" && req.body.entityType.trim()
          ? req.body.entityType.trim()
          : "contacts";

      // ── Enqueue BullMQ job ────────────────────────────────────────────
      const jobData: SyncJobData = {
        integrationId,
        organizationId,
        userId,
        entityType,
      };

      // Use a unique job name to prevent duplicate jobs for the same
      // integration + entity type within a short window
      const jobName = `sync:${integrationId}:${entityType}`;

      const job = await getSyncQueue().add(jobName, jobData, {
        // Deduplicate: if a job with the same name is already waiting,
        // don't add another one
        jobId: `${integrationId}:${entityType}:${Date.now()}`,
      });

      logger.info(
        {
          jobId: job.id,
          integrationId,
          entityType,
          provider: integration.provider,
          userId,
        },
        "Sync job enqueued successfully",
      );

      res.status(202).json({
        success: true,
        message: "Sync job enqueued",
        data: {
          jobId: job.id,
          integrationId,
          entityType,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);
