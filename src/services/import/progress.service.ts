import {
  LeadImportJob,
  LeadImportStatus,
  Prisma,
} from "@prisma/client";

import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

import {
  CreateImportJobInput,
  ImportContext,
} from "./types";

type DB = Prisma.TransactionClient | typeof prisma;

/**
 * -------------------------------------------------------
 * Create Import Job
 * -------------------------------------------------------
 */
export async function createImportJob(
  input: CreateImportJobInput,
  db: DB = prisma
): Promise<LeadImportJob> {
  const membership =
    await db.user.findFirst({
      where: {
        id: input.createdById,
        organizationId:
          input.organizationId,
      },
      select: {
        id: true,
      },
    });

  if (!membership) {
    throw AppError.badRequest(
      "Invalid organization or user."
    );
  }

  return db.leadImportJob.create({
    data: {
      organizationId:
        input.organizationId,

      createdById:
        input.createdById,

      fileName:
        input.fileName,

      status:
        LeadImportStatus.PENDING,
    },
  });
}

/**
 * -------------------------------------------------------
 * Get Import Job
 * -------------------------------------------------------
 */
export async function getImportJobOrThrow(
  jobId: string,
  organizationId: string,
  db: DB = prisma
): Promise<LeadImportJob> {
  const job =
    await db.leadImportJob.findFirst({
      where: {
        id: jobId,
        organizationId,
      },
    });

  if (!job) {
    throw AppError.notFound(
      "Import job not found."
    );
  }

  return job;
}

/**
 * -------------------------------------------------------
 * Mark Job As Processing
 * -------------------------------------------------------
 */
export async function startImportJob(
  context: ImportContext,
  db: DB = prisma
): Promise<void> {
  const result =
    await db.leadImportJob.updateMany({
      where: {
        id: context.jobId,

        organizationId:
          context.organizationId,

        status:
          LeadImportStatus.PENDING,
      },

      data: {
        status:
          LeadImportStatus.PROCESSING,

        startedAt:
          new Date(),

        errorMessage: null,
      },
    });

  if (result.count === 0) {
    throw AppError.badRequest(
      "Import job cannot be started."
    );
  }
}


//part 2
import {
  ImportProgressPayload,
  LeadImportStatusResponse,
} from "./types";

/**
 * -------------------------------------------------------
 * Update Import Progress
 * -------------------------------------------------------
 */
export async function updateProgress(
  context: ImportContext,
  payload: ImportProgressPayload,
  db: DB = prisma
): Promise<void> {
  const result =
    await db.leadImportJob.updateMany({
      where: {
        id: context.jobId,
        organizationId:
          context.organizationId,
        status:
          LeadImportStatus.PROCESSING,
      },

      data: {
        processedRows:
          payload.processedRows,

        successRows:
          payload.successRows,

        failedRows:
          payload.failedRows,
      },
    });

  if (result.count === 0) {
    throw AppError.badRequest(
      "Unable to update import progress."
    );
  }
}

/**
 * -------------------------------------------------------
 * Complete Import
 * -------------------------------------------------------
 */
export async function completeImport(
  context: ImportContext,
  options: {
    totalRows: number;
    processedRows: number;
    successRows: number;
    failedRows: number;
    errorCsvPath?: string | null;
  },
  db: DB = prisma
): Promise<void> {
  const result =
    await db.leadImportJob.updateMany({
      where: {
        id: context.jobId,
        organizationId:
          context.organizationId,
        status:
          LeadImportStatus.PROCESSING,
      },

      data: {
        status:
          LeadImportStatus.COMPLETED,

        totalRows:
          options.totalRows,

        processedRows:
          options.processedRows,

        successRows:
          options.successRows,

        failedRows:
          options.failedRows,

        completedAt:
          new Date(),

        errorCsvPath:
          options.errorCsvPath ??
          null,

        errorMessage: null,
      },
    });

  if (result.count === 0) {
    throw AppError.badRequest(
      "Unable to complete import."
    );
  }
}

/**
 * -------------------------------------------------------
 * Fail Import
 * -------------------------------------------------------
 */
export async function failImport(
  context: ImportContext,
  error: unknown,
  db: DB = prisma
): Promise<void> {
  const message =
    error instanceof Error
      ? error.message
      : "Lead import failed.";

  const result =
    await db.leadImportJob.updateMany({
      where: {
        id: context.jobId,
        organizationId:
          context.organizationId,

        status: {
          in: [
            LeadImportStatus.PENDING,
            LeadImportStatus.PROCESSING,
          ],
        },
      },

      data: {
        status:
          LeadImportStatus.FAILED,

        completedAt:
          new Date(),

        errorMessage:
          message,
      },
    });

  if (result.count === 0) {
    const existing = await db.leadImportJob.findFirst({
      where: {
        id: context.jobId,
        organizationId: context.organizationId,
      },
      select: {
        status: true,
      },
    });

    if (existing?.status === LeadImportStatus.FAILED) {
      return;
    }

    if (!existing) {
      throw AppError.badRequest(
        "Unable to mark import as failed: Job not found."
      );
    }
  }
}

/**
 * -------------------------------------------------------
 * Cancel Import
 * -------------------------------------------------------
 */
export async function cancelImport(
  context: ImportContext,
  db: DB = prisma
): Promise<void> {
  const result =
    await db.leadImportJob.updateMany({
      where: {
        id: context.jobId,
        organizationId:
          context.organizationId,

        status: {
          in: [
            LeadImportStatus.PENDING,
            LeadImportStatus.PROCESSING,
          ],
        },
      },

      data: {
        status:
          LeadImportStatus.CANCELLED,

        completedAt:
          new Date(),

        errorMessage:
          "Import cancelled by user.",
      },
    });

  if (result.count === 0) {
    throw AppError.badRequest(
      "Import cannot be cancelled."
    );
  }
}

/**
 * -------------------------------------------------------
 * Get Import Progress
 * -------------------------------------------------------
 */
export async function getImportProgress(
  context: ImportContext,
  db: DB = prisma
): Promise<LeadImportStatusResponse> {
  const job =
    await getImportJobOrThrow(
      context.jobId,
      context.organizationId,
      db
    );

  const progress =
    job.totalRows === 0
      ? 0
      : Number(
          (
            (job.processedRows /
              job.totalRows) *
            100
          ).toFixed(2)
        );

  return {
    id: job.id,
    status: job.status,
    totalRows: job.totalRows,
    processedRows:
      job.processedRows,
    successRows:
      job.successRows,
    failedRows:
      job.failedRows,
    progress,
    errorCsvPath:
      job.errorCsvPath,
    errorMessage:
      job.errorMessage ?? null,
    startedAt:
      job.startedAt,
    completedAt:
      job.completedAt,
  };
}
