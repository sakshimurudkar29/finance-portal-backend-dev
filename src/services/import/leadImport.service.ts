import { Lead } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { assignLeadByRule } from "../assignmentEngine.service";
import {
  ImportContext,
} from "./types";

import {
  createImportJob,
} from "./progress.service";

import {
  parseImportFile,
  validateRows,
} from "./csvValidation.service";

import {
  persistLeadBatch,
  persistLeadImport,
} from "./leadPersistence.service";

import {
  logLeadImportBatch,
} from "./activity.service";

import {
  generateErrorCsv,
} from "./errorCsv.service";

import {
  saveImportFile,
} from "./fileStorage.service";

import {
  completeImport,
  failImport,
  startImportJob,
  updateProgress,
} from "./progress.service";

import {
  getImportJobOrThrow,
  getImportProgress,
} from "./progress.service";

import {
  fileExists,
  resolveImportFile,
} from "./fileStorage.service";

/**
 * -------------------------------------------------------
 * Configuration
 * -------------------------------------------------------
 */
const IMPORT_BATCH_SIZE = 25;

/**
 * -------------------------------------------------------
 * Public API
 * -------------------------------------------------------
 */
export interface ImportLeadFileInput {
  organizationId: string;

  createdById: string;

  file: Express.Multer.File;
}

/**
 * Internal processing payload.
 */
export interface ProcessImportInput {
  context: ImportContext;

  file: Express.Multer.File;
}

/**
 * -------------------------------------------------------
 * Split rows into batches.
 * -------------------------------------------------------
 */
function createBatches<T>(
  rows: T[],
  batchSize = IMPORT_BATCH_SIZE
): T[][] {
  const batches: T[][] = [];

  for (
    let index = 0;
    index < rows.length;
    index += batchSize
  ) {
    batches.push(
      rows.slice(
        index,
        index + batchSize
      )
    );
  }

  return batches;
}

/**
 * -------------------------------------------------------
 * Create Lead Import
 *
 * Creates the import job and immediately
 * returns its identifier.
 *
 * The import itself runs asynchronously.
 * -------------------------------------------------------
 */
export async function createLeadImport(
  input: ImportLeadFileInput
): Promise<{ jobId: string }> {
  if (!input.file) {
    throw AppError.badRequest(
      "CSV file is required."
    );
  }

  const job =
    await createImportJob({
      organizationId:
        input.organizationId,

      createdById:
        input.createdById,

      fileName:
        input.file.originalname,
    });

  const context: ImportContext = {
    jobId: job.id,

    organizationId:
      input.organizationId,

    createdById:
      input.createdById,
  };

  /**
   * Fire-and-forget.
   *
   * We intentionally do not await this
   * because imports execute in the
   * background.
   */
  void importLeadsAsync({
    context,
    file: input.file,
  });

  return {
    jobId: job.id,
  };
}

/**
 * -------------------------------------------------------
 * Background Import Runner
 * -------------------------------------------------------
 */
function importLeadsAsync(
  input: ProcessImportInput
): void {
  setImmediate(async () => {
    try {
      await processImport(input);
    } catch (error) {
      console.error(
        "[Lead Import]",
        error
      );
      try {
        await failImport(input.context, error);
      } catch {
        // Safe: failImport is idempotent
      }
    }
  });
}


//  part 2

/**
 * -------------------------------------------------------
 * Core Import Orchestrator
 * -------------------------------------------------------
 */
export async function processImport(
  input: ProcessImportInput
): Promise<void> {
  const { context, file } = input;

  try {
    /**
     * Move job to PROCESSING.
     */
    await startImportJob(context);

    /**
     * ---------------------------------------
     * Parse uploaded CSV
     * ---------------------------------------
     */
    const {
      rows,
      normalizedRows,
    } = await parseImportFile(file);

    /**
     * ---------------------------------------
     * Validate parsed rows
     * ---------------------------------------
     */
    const {
      validRows,
      failedRows,
      totalRows,
    } = await validateRows(
      context.organizationId,
      rows,
      normalizedRows
    );

    const rejectionReasonsSummary = failedRows.reduce<Record<string, number>>((acc, r) => {
      acc[r.reason] = (acc[r.reason] || 0) + 1;
      return acc;
    }, {});

    console.info("[Lead Import Validation Diagnostic]", {
      jobId: context.jobId,
      totalRows,
      validRowsCount: validRows.length,
      failedRowsCount: failedRows.length,
      rejectionReasonsSummary,
    });

    /**
     * ---------------------------------------
     * Split into 500-row batches
     * ---------------------------------------
     */
    const batches =
      createBatches(validRows);

    /**
     * ---------------------------------------
     * Progress counters
     * ---------------------------------------
     */
    let processedRows = 0;

    let successRows = 0;

    const failedCount =
      failedRows.length;


    // let errorCsvPath:
    //   | string
    //   | undefined;
    let errorCsvPath: string | null = null;

    /**
     * ---------------------------------------
     * Process each batch
     * ---------------------------------------
     */
    for (const batch of batches) {
      let batchSucceeded = false;
      let leads: Lead[] = [];

      try {
        leads = await prisma.$transaction(
          async (tx) => {
            /**
             * Persist CRM entities.
             */
            const persistedLeads = await persistLeadBatch(
              tx,
              context,
              batch
            );

            await logLeadImportBatch(
              tx,
              context,
              persistedLeads
            );

            return persistedLeads;
          },
          { timeout: 120000 }
        );
        batchSucceeded = true;
      } catch (batchErr: any) {
        const isUniqueConstraint =
          batchErr?.code === "P2002" ||
          batchErr?.message?.includes("Unique constraint failed") ||
          batchErr?.message?.includes("duplicate key value");

        if (!isUniqueConstraint) {
          throw batchErr;
        }

        // Handle unique constraint conflict gracefully by isolating rows individually
        console.warn(
          `[Lead Import] Batch hit unique constraint conflict for job ${context.jobId}; falling back to per-row resolution.`
        );

        for (const row of batch) {
          try {
            const singleLead = await prisma.$transaction(
              async (tx) => {
                const persisted = await persistLeadImport(tx, context, row);
                await logLeadImportBatch(tx, context, [persisted]);
                return persisted;
              },
              { timeout: 15000 }
            );

            leads.push(singleLead);
            processedRows += 1;
            successRows += 1;
          } catch (rowErr: any) {
            processedRows += 1;
            let reason = "Lead already exists.";
            const target = rowErr?.meta?.target;
            const targetStr = Array.isArray(target)
              ? target.join(",")
              : String(target || rowErr?.message || "");

            if (targetStr.includes("normalizedEmail") || targetStr.includes("email")) {
              reason = "Email already exists.";
            } else if (targetStr.includes("normalizedPhone") || targetStr.includes("phone")) {
              reason = "Phone already exists.";
            }

            failedRows.push({
              row: row.csvRow,
              reason,
              data: row.lead as any,
            });
          }
        }
      }

      if (batchSucceeded) {
        processedRows += batch.length;
        successRows += batch.length;
      }

      for (const lead of leads) {
        // Only run automatic assignment when no assignee was explicitly provided
        if (!lead.assignedToId) {
          try {
            await assignLeadByRule({
              leadId: lead.id,
              organizationId: context.organizationId,
              createdById: context.createdById,
            });
          } catch (error) {
            console.error(
              "[Lead Import] Auto assignment failed",
              {
                jobId: context.jobId,
                leadId: lead.id,
                error,
              }
            );
          }
        }
      }

      /**
       * -----------------------------------
       * Update progress with accurate counts
       * -----------------------------------
       */
      await updateProgress(
        context,
        {
          processedRows,
          successRows,
          failedRows: failedRows.length,
        }
      );
    }

    //part 3

    /**
     * ---------------------------------------
     * Generate Error CSV
     * ---------------------------------------
     *
     * Only generated when one or more rows
     * failed validation.
     */
    const errorCsv =
      generateErrorCsv(
        failedRows
      );

    if (errorCsv) {
      errorCsvPath =
        await saveImportFile(
          `${context.jobId}.csv`,
          errorCsv
        );
    }

    /**
     * ---------------------------------------
     * Complete Import
     * ---------------------------------------
     */
    await completeImport(
      context,
      {
        totalRows,
        processedRows,
        successRows,
        failedRows: failedRows.length,
        errorCsvPath,
      }
    );

    return;
  } catch (error) {
    /**
     * ---------------------------------------
     * Mark Import As Failed
     * ---------------------------------------
     */
    await failImport(
      context,
      error
    );

    throw error;
  }
}

/// part 4

/**
 * -------------------------------------------------------
 * Get Lead Import Status
 *
 * Used by:
 * GET /leads/import/:jobId
 * -------------------------------------------------------
 */
export async function getLeadImportStatus(
  context: ImportContext
) {
  return getImportProgress(context);
}

/**
 * -------------------------------------------------------
 * Resolve Error CSV
 *
 * Used by:
 * GET /leads/import/:jobId/errors
 *
 * Returns the absolute file path that the
 * router can stream using res.download().
 * -------------------------------------------------------
 */
export async function getLeadImportErrorFile(
  context: ImportContext
): Promise<string> {
  const job =
    await getImportJobOrThrow(
      context.jobId,
      context.organizationId
    );

  if (!job.errorCsvPath) {
    throw AppError.notFound(
      "No error CSV available for this import."
    );
  }

  const exists =
    await fileExists(
      job.errorCsvPath
    );

  if (!exists) {
    throw AppError.notFound(
      "Error CSV file no longer exists."
    );
  }

  return resolveImportFile(
    job.errorCsvPath
  );
}

/**
 * -------------------------------------------------------
 * Import Summary
 *
 * Useful for dashboards and admin panels.
 * -------------------------------------------------------
 */
export async function getLeadImportSummary(
  context: ImportContext
) {
  const [
    job,
    progress,
  ] = await Promise.all([
    getImportJobOrThrow(
      context.jobId,
      context.organizationId
    ),

    getImportProgress(context),
  ]);

  return {
    ...progress,

    fileName: job.fileName,

    uploadFilePath:
      job.uploadFilePath,

    errorMessage:
      job.errorMessage,

    hasErrorCsv:
      Boolean(
        job.errorCsvPath
      ),

    createdAt:
      job.createdAt,

    updatedAt:
      job.updatedAt,
  };
}
