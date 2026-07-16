import { z } from "zod";

export const getAuditLogsSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});

export const auditLogIdSchema = z.object({
  auditLogId: z.string().min(1),
});