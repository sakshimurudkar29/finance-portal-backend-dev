import { LeadStatus } from "@prisma/client";

import { LeadCSVRow } from "../../utils/readCsv";

/**
 * -------------------------------------------------------
 * Shared Context
 *
 * Passed between all import services.
 * -------------------------------------------------------
 */
export interface ImportContext {
  jobId: string;
  organizationId: string;
  createdById: string;
}

/**
 * -------------------------------------------------------
 * Create Import Job
 * -------------------------------------------------------
 */
export interface CreateImportJobInput {
  organizationId: string;
  createdById: string;
  fileName: string;
}

/**
 * -------------------------------------------------------
 * Start Import
 *
 * Used by createLeadImport().
 * -------------------------------------------------------
 */
export interface StartLeadImportInput {
  organizationId: string;
  createdById: string;
  file: Express.Multer.File;
}

/**
 * -------------------------------------------------------
 * Process Import
 *
 * Used internally by the orchestrator.
 * -------------------------------------------------------
 */
export interface ProcessImportInput {
  context: ImportContext;
  file: Express.Multer.File;
}

/**
 * -------------------------------------------------------
 * Progress Update
 * -------------------------------------------------------
 */
export interface ImportProgressPayload {
  processedRows: number;
  successRows: number;
  failedRows: number;
}

/**
 * -------------------------------------------------------
 * Lead Domain Model
 *
 * Produced by csvValidation.service.ts
 *
 * No Prisma models should be referenced here.
 * -------------------------------------------------------
 */
export interface LeadImportData {
  name: string;
  email: string | null;
  normalizedEmail?: string | null;
  phone: string | null;
  normalizedPhone?: string | null;
  company: string | null;
  industry: string | null;
  companySize: string | null;
  jobTitle: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  language: string | null;
  pinCode: string | null;
  territory: string | null;
  product: string | null;
  budget: number | null;
  source: string | null;
  status: LeadStatus;
  assignedToId: string | null;
  externalId: string | null;
  customFields?: Record<string, string>;
}

/**
 * -------------------------------------------------------
 * Valid CSV Row
 * -------------------------------------------------------
 */
export interface ValidatedLeadRow {
  csvRow: number;

  lead: LeadImportData;

  tags: string[];

  note: string | null;
}

/**
 * -------------------------------------------------------
 * Invalid CSV Row
 * -------------------------------------------------------
 */
export interface FailedImportRow {
  row: number;

  reason: string;

  data: LeadCSVRow;
}

/**
 * -------------------------------------------------------
 * CSV Validation Result
 * -------------------------------------------------------
 */
export interface CsvValidationResult {
  validRows: ValidatedLeadRow[];

  failedRows: FailedImportRow[];

  totalRows: number;
}

/**
 * -------------------------------------------------------
 * Batch Persistence Result
 *
 * Returned by leadPersistence.service.ts
 * -------------------------------------------------------
 */
export interface PersistLeadBatchResult {
  leadIds: string[];

  insertedCount: number;
}

/**
 * -------------------------------------------------------
 * Import Status
 *
 * Returned by progress.service.ts
 * -------------------------------------------------------
 */
export interface LeadImportStatusResponse {
  id: string;

  status: string;

  totalRows: number;

  processedRows: number;

  successRows: number;

  failedRows: number;

  progress: number;

  errorCsvPath: string | null;

  errorMessage?: string | null;

  startedAt: Date | null;

  completedAt: Date | null;
}