import { z } from "zod";
import { ProjectStatus, ProjectMemberRole, TaskPriority, TaskStatus, FileDetectedType } from "@prisma/client";
import { createTaskSchema } from "./task.validator";

// ── Project CRUD Schemas ───────────────────────────────────────────────────

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "Project name is required"),
  description: z.string().nullable().optional(),
  clientId: z.string().nullable().optional(),
  status: z.nativeEnum(ProjectStatus).optional().default(ProjectStatus.PLANNING),
  startDate: z.string().datetime().nullable().optional(),
  endDate: z.string().datetime().nullable().optional(),
});

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().nullable().optional(),
  clientId: z.string().nullable().optional(),
  status: z.nativeEnum(ProjectStatus).optional(),
  startDate: z.string().datetime().nullable().optional(),
  endDate: z.string().datetime().nullable().optional(),
});

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

// ── Project-Scoped Task Schemas ───────────────────────────────────────────

export const createProjectTaskSchema = createTaskSchema.omit({ projectId: true }).extend({
  projectId: z.string().optional(), // Ignored / overridden by URL param
});

export type CreateProjectTaskInput = z.infer<typeof createProjectTaskSchema>;

export const listProjectTasksQuerySchema = z.object({
  assignedToId: z.string().optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  search: z.string().optional(),
  dueDate: z.string().optional(),
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
});

export type ListProjectTasksQuery = z.infer<typeof listProjectTasksQuerySchema>;

// ── Project-Scoped Page Schemas ───────────────────────────────────────────

export const createProjectPageSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(500),
  icon: z.string().max(100).optional(),
  coverImage: z.string().url("Must be a valid URL").optional(),
  parentId: z.string().cuid("Invalid parent page ID").optional(),
});

export type CreateProjectPageInput = z.infer<typeof createProjectPageSchema>;

export const listProjectPagesQuerySchema = z.object({
  parentId: z.string().optional(),
  isArchived: z.coerce.boolean().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
});

export type ListProjectPagesQuery = z.infer<typeof listProjectPagesQuerySchema>;

export const linkProjectFileSchema = z
  .object({
    fileUploadId: z.string().optional(),
    fileId: z.string().optional(),
  })
  .refine((data) => !!(data.fileUploadId || data.fileId), {
    message: "fileUploadId or fileId is required",
    path: ["fileUploadId"],
  })
  .transform((data) => ({
    fileUploadId: (data.fileUploadId || data.fileId) as string,
  }));

export type LinkProjectFileInput = z.infer<typeof linkProjectFileSchema>;

export const listProjectFilesQuerySchema = z.object({
  detectedType: z.nativeEnum(FileDetectedType).optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
});

export type ListProjectFilesQuery = z.infer<typeof listProjectFilesQuerySchema>;

// ── Project Member Schemas ─────────────────────────────────────────────────

export const addProjectMemberSchema = z.object({
  userId: z.string().min(1, "userId is required"),
  role: z.nativeEnum(ProjectMemberRole).optional().default(ProjectMemberRole.MEMBER),
});

export type AddProjectMemberInput = z.infer<typeof addProjectMemberSchema>;

export const updateProjectMemberSchema = z.object({
  role: z.nativeEnum(ProjectMemberRole, { required_error: "Role is required" }),
});

export type UpdateProjectMemberInput = z.infer<typeof updateProjectMemberSchema>;
