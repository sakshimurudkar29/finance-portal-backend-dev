import { LeadStatus } from "@prisma/client";
import { LeadCSVRow } from "../../utils/readCsv";

export type LeadImportMode = "parser" | "ai" | "auto";

export interface ParseImportFileOptions {
  mode?: LeadImportMode;
}

export interface ImportContext {
  jobId: string;
  organizationId: string;
  createdById: string;
  mode?: LeadImportMode;
}

export interface CreateImportJobInput {
  organizationId: string;
  createdById: string;
  fileName: string;
  mode?: LeadImportMode;
}

export interface StartLeadImportInput {
  organizationId: string;
  createdById: string;
  file: Express.Multer.File;
  mode?: LeadImportMode;
}

export interface ProcessImportInput {
  context: ImportContext;
  file: Express.Multer.File;
  mode?: LeadImportMode;
}

export interface ImportProgressPayload {
  processedRows: number;
  successRows: number;
  failedRows: number;
}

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

export interface ValidatedLeadRow {
  csvRow: number;
  lead: LeadImportData;
  tags: string[];
  note: string | null;
}

export interface FailedImportRow {
  row: number;
  reason: string;
  data: LeadCSVRow;
}

export interface CsvValidationResult {
  validRows: ValidatedLeadRow[];
  failedRows: FailedImportRow[];
  totalRows: number;
}

export interface PersistLeadBatchResult {
  leadIds: string[];
  insertedCount: number;
}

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
  mode?: string;
}
