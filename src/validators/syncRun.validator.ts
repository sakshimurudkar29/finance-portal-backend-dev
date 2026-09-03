import { z } from "zod";

export const syncStatusEnum = z.enum([
  "PENDING",
  "RUNNING",
  "SUCCESS",
  "COMPLETED",
  "PARTIAL_SUCCESS",
  "FAILED",
  "CANCELLED",
]);

export type SyncStatusType = z.infer<typeof syncStatusEnum>;

export const syncRunIdParamSchema = z.object({
  id: z.string().trim().min(1, "Integration ID is required"),
  runId: z.string().trim().min(1, "SyncRun ID is required"),
});

export const syncErrorIdParamSchema = z.object({
  id: z.string().trim().min(1, "Integration ID is required"),
  errorId: z.string().trim().min(1, "SyncError ID is required"),
});

export const listSyncRunsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: syncStatusEnum.optional(),
  direction: z.enum(["INBOUND", "OUTBOUND"]).optional(),
  entityType: z.string().optional(),
  fromDate: z.string().datetime().optional(),
  toDate: z.string().datetime().optional(),
});

export type ListSyncRunsQuery = z.infer<typeof listSyncRunsQuerySchema>;

export const listSyncErrorsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  retryable: z
    .preprocess((val) => {
      if (val === "true" || val === true) return true;
      if (val === "false" || val === false) return false;
      return val;
    }, z.boolean())
    .optional(),
  resolved: z
    .preprocess((val) => {
      if (val === "true" || val === true) return true;
      if (val === "false" || val === false) return false;
      return val;
    }, z.boolean())
    .optional(),
  entityType: z.string().optional(),
  errorCode: z.string().optional(),
});

export type ListSyncErrorsQuery = z.infer<typeof listSyncErrorsQuerySchema>;

export const createSyncRunSchema = z.object({
  direction: z.enum(["INBOUND", "OUTBOUND"]).default("INBOUND"),
  trigger: z.enum(["MANUAL", "SCHEDULED", "WEBHOOK", "SYSTEM"]).default("MANUAL"),
  entityType: z.string().default("ALL"),
  jobId: z.string().optional(),
  cursor: z.string().optional(),
  status: syncStatusEnum.optional().default("PENDING"),
});

export type CreateSyncRunInput = z.infer<typeof createSyncRunSchema>;

