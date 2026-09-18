import { z } from "zod";
import { AttachmentTargetType } from "@prisma/client";

// ── Attachment Creation Schema ──────────────────────────────────────────────
export const createAttachmentSchema = z
  .object({
    fileUploadId: z.string().trim().min(1, "fileUploadId is required"),
    entityType: z.nativeEnum(AttachmentTargetType, {
      errorMap: () => ({ message: "entityType must be PAGE, TASK, or PROJECT" }),
    }),
    entityId: z.string().trim().min(1, "entityId is required"),
    taskId: z.string().trim().nullable().optional(),
    pageId: z.string().trim().nullable().optional(),
    projectId: z.string().trim().nullable().optional(),
    metadata: z.record(z.any()).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    // Enforce strict consistency between entityId and foreign keys
    if (data.entityType === AttachmentTargetType.PROJECT) {
      if (data.projectId && data.projectId !== data.entityId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Conflicting projectId provided for PROJECT entity: expected ${data.entityId}, got ${data.projectId}`,
          path: ["projectId"],
        });
      }
      if (data.taskId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "taskId must not be provided when entityType is PROJECT",
          path: ["taskId"],
        });
      }
      if (data.pageId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "pageId must not be provided when entityType is PROJECT",
          path: ["pageId"],
        });
      }
    } else if (data.entityType === AttachmentTargetType.TASK) {
      if (data.taskId && data.taskId !== data.entityId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Conflicting taskId provided for TASK entity: expected ${data.entityId}, got ${data.taskId}`,
          path: ["taskId"],
        });
      }
      if (data.projectId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "projectId must not be provided when entityType is TASK",
          path: ["projectId"],
        });
      }
      if (data.pageId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "pageId must not be provided when entityType is TASK",
          path: ["pageId"],
        });
      }
    } else if (data.entityType === AttachmentTargetType.PAGE) {
      if (data.pageId && data.pageId !== data.entityId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Conflicting pageId provided for PAGE entity: expected ${data.entityId}, got ${data.pageId}`,
          path: ["pageId"],
        });
      }
      if (data.projectId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "projectId must not be provided when entityType is PAGE",
          path: ["projectId"],
        });
      }
      if (data.taskId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "taskId must not be provided when entityType is PAGE",
          path: ["taskId"],
        });
      }
    }
  });

export type CreateAttachmentInput = z.infer<typeof createAttachmentSchema>;

// ── Attachment List Query Schema ────────────────────────────────────────────
export const listAttachmentsQuerySchema = z.object({
  entityType: z.nativeEnum(AttachmentTargetType).optional(),
  entityId: z.string().optional(),
  fileUploadId: z.string().optional(),
  isArchived: z
    .union([z.boolean(), z.enum(["true", "false"])])
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      return val === true || val === "true";
    }),
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
});

export type ListAttachmentsQuery = z.infer<typeof listAttachmentsQuerySchema>;

// ── Attachment Update Schema ────────────────────────────────────────────────
export const updateAttachmentSchema = z.object({
  metadata: z.record(z.any()).nullable().optional(),
});

export type UpdateAttachmentInput = z.infer<typeof updateAttachmentSchema>;

// ── Attachment Archive Schema ───────────────────────────────────────────────
export const archiveAttachmentSchema = z.object({
  isArchived: z.boolean().default(true),
});

export type ArchiveAttachmentInput = z.infer<typeof archiveAttachmentSchema>;

// ── Export Formats ──────────────────────────────────────────────────────────
export const ExportFormatEnum = z.enum(["csv", "xlsx", "markdown", "html", "pdf"]);
export type ExportFormat = z.infer<typeof ExportFormatEnum>;

// ── Export Request Schema ───────────────────────────────────────────────────
export const exportRequestSchema = z.object({
  entityType: z.nativeEnum(AttachmentTargetType, {
    errorMap: () => ({ message: "entityType must be PAGE, TASK, or PROJECT" }),
  }),
  entityId: z.string().trim().min(1, "entityId is required"),
  format: ExportFormatEnum,
  options: z
    .object({
      includeAttachments: z.boolean().default(true).optional(),
      includeChildren: z.boolean().default(true).optional(),
      includeActivities: z.boolean().default(false).optional(),
      includeComments: z.boolean().default(false).optional(),
      fields: z.array(z.string()).optional(),
    })
    .optional(),
});

export type ExportRequestInput = z.infer<typeof exportRequestSchema>;

