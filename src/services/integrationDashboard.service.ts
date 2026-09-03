import { prisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import { SyncErrorDTO, SyncRunDTO, SyncRunService } from "./syncRun.service";

export type IntegrationHealthStatus = "HEALTHY" | "DEGRADED" | "UNHEALTHY" | "INACTIVE";

export interface IntegrationDashboardDTO {
  integration: {
    id: string;
    name: string;
    provider: string;
    category: string;
    status: string;
    health: IntegrationHealthStatus;
    enabled: boolean;
    lastSyncedAt: string | null;
    lastSuccessfulSync: string | null;
    nextScheduledSync: string | null;
    syncFrequencyMinutes: number;
    errorCount: number;
    errorMessage: string | null;
    createdAt: string;
    updatedAt: string;
  };
  metrics: {
    totalRuns: number;
    successfulRuns: number;
    failedRuns: number;
    partialSuccessRuns: number;
    successRate: number;
    aggregateCounters: {
      fetched: number;
      created: number;
      updated: number;
      skipped: number;
      failed: number;
    };
  };
  recentFailures: SyncErrorDTO[];
  recentRuns: SyncRunDTO[];
}

export interface AllIntegrationsDashboardDTO {
  overview: {
    totalIntegrations: number;
    activeIntegrations: number;
    healthyIntegrations: number;
    degradedIntegrations: number;
    unhealthyIntegrations: number;
    inactiveIntegrations: number;
    totalRuns: number;
    overallSuccessRate: number;
    aggregateCounters: {
      fetched: number;
      created: number;
      updated: number;
      skipped: number;
      failed: number;
    };
  };
  integrations: Array<{
    id: string;
    name: string;
    provider: string;
    status: string;
    health: IntegrationHealthStatus;
    enabled: boolean;
    lastSyncedAt: string | null;
    nextScheduledSync: string | null;
    errorCount: number;
    totalRuns: number;
    successRate: number;
  }>;
}

export class IntegrationDashboardService {
  /**
   * Determine health status based on status, error count, and recent runs.
   */
  public static computeHealth(
    status: string,
    enabled: boolean,
    errorCount: number,
    latestRunStatus?: string
  ): IntegrationHealthStatus {
    if (!enabled || status === "DISCONNECTED" || status === "PAUSED") {
      return "INACTIVE";
    }

    if (status === "ERROR" || errorCount > 5 || latestRunStatus === "FAILED") {
      return "UNHEALTHY";
    }

    if (errorCount > 0 || latestRunStatus === "PARTIAL_SUCCESS") {
      return "DEGRADED";
    }

    return "HEALTHY";
  }

  /**
   * Calculate next scheduled sync time based on last sync and configured interval.
   */
  public static computeNextScheduledSync(
    lastSyncedAt: Date | null,
    frequencyMinutes: number = 60
  ): Date {
    const baseTime = lastSyncedAt ? new Date(lastSyncedAt) : new Date();
    return new Date(baseTime.getTime() + frequencyMinutes * 60 * 1000);
  }

  /**
   * Get single integration dashboard.
   */
  public static async getIntegrationDashboard(
    organizationId: string,
    integrationId: string
  ): Promise<IntegrationDashboardDTO> {
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    // Query sync runs for metrics and recent history
    const syncRuns = await prisma.syncRun.findMany({
      where: { integrationId, organizationId },
      orderBy: { startedAt: "desc" },
    });

    // Query recent errors
    const recentErrors = await prisma.syncError.findMany({
      where: { organizationId, syncRun: { integrationId } },
      orderBy: { createdAt: "desc" },
      take: 5,
    });

    // Aggregate counters and calculate success rate
    let totalFetched = 0;
    let totalCreated = 0;
    let totalUpdated = 0;
    let totalSkipped = 0;
    let totalFailed = 0;

    let successfulRuns = 0;
    let failedRuns = 0;
    let partialSuccessRuns = 0;
    let lastSuccessfulSyncDate: Date | null = null;

    for (const run of syncRuns) {
      const dto = SyncRunService.toSyncRunDTO(run);
      totalFetched += dto.fetched;
      totalCreated += dto.created;
      totalUpdated += dto.updated;
      totalSkipped += dto.skipped;
      totalFailed += dto.failed;

      if (dto.status === "SUCCESS" || dto.status === "COMPLETED") {
        successfulRuns++;
        if (!lastSuccessfulSyncDate && dto.endedAt) {
          lastSuccessfulSyncDate = new Date(dto.endedAt);
        }
      } else if (dto.status === "PARTIAL_SUCCESS") {
        partialSuccessRuns++;
      } else if (dto.status === "FAILED") {
        failedRuns++;
      }
    }

    const totalRuns = syncRuns.length;
    const effectiveSuccess = successfulRuns + partialSuccessRuns * 0.5;
    const successRate = totalRuns > 0 ? Number(((effectiveSuccess / totalRuns) * 100).toFixed(2)) : 100;

    // Config sync frequency
    const configObj = (integration.config && typeof integration.config === "object") ? (integration.config as any) : {};
    const frequencyMinutes = Number(configObj.syncFrequencyMinutes || 60);

    const latestRunStatus = syncRuns.length > 0 ? syncRuns[0].status : undefined;
    const health = this.computeHealth(
      integration.status,
      integration.enabled,
      integration.errorCount,
      latestRunStatus
    );

    const nextSync = integration.enabled
      ? this.computeNextScheduledSync(integration.lastSyncedAt, frequencyMinutes)
      : null;

    const lastSuccessIso = lastSuccessfulSyncDate
      ? lastSuccessfulSyncDate.toISOString()
      : integration.lastSyncedAt
      ? integration.lastSyncedAt.toISOString()
      : null;

    return {
      integration: {
        id: integration.id,
        name: integration.name,
        provider: integration.provider,
        category: integration.category,
        status: integration.status,
        health,
        enabled: integration.enabled,
        lastSyncedAt: integration.lastSyncedAt ? integration.lastSyncedAt.toISOString() : null,
        lastSuccessfulSync: lastSuccessIso,
        nextScheduledSync: nextSync ? nextSync.toISOString() : null,
        syncFrequencyMinutes: frequencyMinutes,
        errorCount: integration.errorCount,
        errorMessage: integration.errorMessage || null,
        createdAt: integration.createdAt.toISOString(),
        updatedAt: integration.updatedAt.toISOString(),
      },
      metrics: {
        totalRuns,
        successfulRuns,
        failedRuns,
        partialSuccessRuns,
        successRate,
        aggregateCounters: {
          fetched: totalFetched,
          created: totalCreated,
          updated: totalUpdated,
          skipped: totalSkipped,
          failed: totalFailed,
        },
      },
      recentFailures: recentErrors.map((e) => SyncRunService.toSyncErrorDTO(e, integrationId)),
      recentRuns: syncRuns.slice(0, 5).map((r) => SyncRunService.toSyncRunDTO(r)),
    };
  }

  /**
   * Get organization-wide integration dashboard overview.
   */
  public static async getAllIntegrationsDashboard(
    organizationId: string
  ): Promise<AllIntegrationsDashboardDTO> {
    const integrations = await prisma.integration.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    });

    let healthyCount = 0;
    let degradedCount = 0;
    let unhealthyCount = 0;
    let inactiveCount = 0;

    let globalTotalRuns = 0;
    let globalSuccessfulRuns = 0;

    let globalFetched = 0;
    let globalCreated = 0;
    let globalUpdated = 0;
    let globalSkipped = 0;
    let globalFailed = 0;

    const listSummaries = [];

    for (const integration of integrations) {
      const syncRuns = await prisma.syncRun.findMany({
        where: { integrationId: integration.id, organizationId },
        orderBy: { startedAt: "desc" },
      });

      let intSuccessful = 0;
      for (const run of syncRuns) {
        const dto = SyncRunService.toSyncRunDTO(run);
        globalFetched += dto.fetched;
        globalCreated += dto.created;
        globalUpdated += dto.updated;
        globalSkipped += dto.skipped;
        globalFailed += dto.failed;

        if (dto.status === "SUCCESS" || dto.status === "COMPLETED") {
          intSuccessful++;
          globalSuccessfulRuns++;
        }
      }

      globalTotalRuns += syncRuns.length;
      const intSuccessRate = syncRuns.length > 0 ? Number(((intSuccessful / syncRuns.length) * 100).toFixed(2)) : 100;

      const latestRunStatus = syncRuns.length > 0 ? syncRuns[0].status : undefined;
      const health = this.computeHealth(
        integration.status,
        integration.enabled,
        integration.errorCount,
        latestRunStatus
      );

      if (health === "HEALTHY") healthyCount++;
      else if (health === "DEGRADED") degradedCount++;
      else if (health === "UNHEALTHY") unhealthyCount++;
      else inactiveCount++;

      const configObj = (integration.config && typeof integration.config === "object") ? (integration.config as any) : {};
      const frequencyMinutes = Number(configObj.syncFrequencyMinutes || 60);
      const nextSync = integration.enabled
        ? this.computeNextScheduledSync(integration.lastSyncedAt, frequencyMinutes)
        : null;

      listSummaries.push({
        id: integration.id,
        name: integration.name,
        provider: integration.provider,
        status: integration.status,
        health,
        enabled: integration.enabled,
        lastSyncedAt: integration.lastSyncedAt ? integration.lastSyncedAt.toISOString() : null,
        nextScheduledSync: nextSync ? nextSync.toISOString() : null,
        errorCount: integration.errorCount,
        totalRuns: syncRuns.length,
        successRate: intSuccessRate,
      });
    }

    const overallSuccessRate = globalTotalRuns > 0 ? Number(((globalSuccessfulRuns / globalTotalRuns) * 100).toFixed(2)) : 100;

    return {
      overview: {
        totalIntegrations: integrations.length,
        activeIntegrations: integrations.filter((i) => i.enabled && i.status === "ACTIVE").length,
        healthyIntegrations: healthyCount,
        degradedIntegrations: degradedCount,
        unhealthyIntegrations: unhealthyCount,
        inactiveIntegrations: inactiveCount,
        totalRuns: globalTotalRuns,
        overallSuccessRate,
        aggregateCounters: {
          fetched: globalFetched,
          created: globalCreated,
          updated: globalUpdated,
          skipped: globalSkipped,
          failed: globalFailed,
        },
      },
      integrations: listSummaries,
    };
  }
}

