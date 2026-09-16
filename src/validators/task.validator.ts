import { z } from "zod";
import { TaskPriority, TaskStatus } from "@prisma/client";

export const createTaskSchema = z.object({
  title: z.string().min(1, "Title is required"),
  description: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  dueDate: z.string().datetime().optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  leadId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  reminderMinutes: z.number().int().positive().optional(),
  reminderType: z.enum(["EMAIL", "SMS", "PUSH"]).optional(),
  dependsOnIds: z.array(z.string()).optional(),
  workspaceId: z.string().optional(),
  parentTaskId: z.string().nullable().optional(),
});

export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const listTasksQuerySchema = z.object({
  assignedToId: z.string().optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  dueDate: z.string().optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  leadId: z.string().optional(),
  dealId: z.string().optional(),
  projectId: z.string().optional(),
  search: z.string().optional(),
  workspaceId: z.string().optional(),
  parentTaskId: z.string().optional(),
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
});

export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const updateTaskSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  leadId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  reminderMinutes: z.number().int().positive().optional(),
  reminderType: z.enum(["EMAIL", "SMS", "PUSH"]).optional(),
  dependsOnIds: z.array(z.string()).optional(),
  workspaceId: z.string().optional(),
  parentTaskId: z.string().nullable().optional(),
});

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const bulkUpdateTasksSchema = z.object({
  taskIds: z
    .array(z.string().min(1, "Task ID cannot be empty"))
    .min(1, "At least 1 task ID is required")
    .max(20, "Maximum 20 tasks can be updated at once"),
  update: updateTaskSchema.optional(),
  data: updateTaskSchema.optional(),
  workspaceId: z.string().optional(),
  // Direct fields support for flat payloads
  title: z.string().min(1).optional(),
  description: z.string().nullable().optional(),
  assignedToId: z.string().nullable().optional(),
  dueDate: z.string().datetime().nullable().optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  status: z.nativeEnum(TaskStatus).optional(),
  leadId: z.string().nullable().optional(),
  dealId: z.string().nullable().optional(),
  projectId: z.string().nullable().optional(),
  parentTaskId: z.string().nullable().optional(),
});

export type BulkUpdateTasksInput = z.infer<typeof bulkUpdateTasksSchema>;

// ────────────────────────────────────────────────────────────────────────────
// Comments Schemas
// ────────────────────────────────────────────────────────────────────────────
export const createCommentSchema = z.object({
  content: z
    .string({ required_error: "Comment content is required" })
    .trim()
    .min(1, "Comment content cannot be empty")
    .max(10000, "Comment content cannot exceed 10,000 characters"),
});

export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const updateCommentSchema = z.object({
  content: z
    .string({ required_error: "Comment content is required" })
    .trim()
    .min(1, "Comment content cannot be empty")
    .max(10000, "Comment content cannot exceed 10,000 characters"),
});

export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;

export const listCommentsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
});

export type ListCommentsQuery = z.infer<typeof listCommentsQuerySchema>;

// ────────────────────────────────────────────────────────────────────────────
// Subtasks Schemas
// ────────────────────────────────────────────────────────────────────────────
export const createSubtaskSchema = createTaskSchema;
export type CreateSubtaskInput = z.infer<typeof createSubtaskSchema>;

export const updateSubtaskSchema = updateTaskSchema;
export type UpdateSubtaskInput = z.infer<typeof updateSubtaskSchema>;

export const listSubtasksQuerySchema = listTasksQuerySchema;
export type ListSubtasksQuery = z.infer<typeof listSubtasksQuerySchema>;

// ────────────────────────────────────────────────────────────────────────────
// Dependencies Schemas
// ────────────────────────────────────────────────────────────────────────────
export const createDependencySchema = z.object({
  dependencyId: z.string({ required_error: "Dependency task ID is required" }).min(1, "Dependency ID cannot be empty").optional(),
  dependsOnTaskId: z.string().min(1).optional(),
  targetTaskId: z.string().min(1).optional(),
}).refine(
  (data) => Boolean(data.dependencyId || data.dependsOnTaskId || data.targetTaskId),
  {
    message: "Dependency task ID is required (use dependencyId or dependsOnTaskId)",
    path: ["dependencyId"],
  }
);

export type CreateDependencyInput = z.infer<typeof createDependencySchema>;

// ────────────────────────────────────────────────────────────────────────────
// Activity Timeline Schemas
// ────────────────────────────────────────────────────────────────────────────
export const listActivityQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
  type: z.string().optional(),
});

export type ListActivityQuery = z.infer<typeof listActivityQuerySchema>;

// ────────────────────────────────────────────────────────────────────────────
// My Tasks & Assignment Events Schemas
// ────────────────────────────────────────────────────────────────────────────
export const getMyTasksQuerySchema = z.object({
  status: z.nativeEnum(TaskStatus).optional(),
  priority: z.nativeEnum(TaskPriority).optional(),
  projectId: z.string().optional(),
  dueDate: z.string().optional(),
  search: z.string().optional(),
  page: z.coerce.number().int().positive().default(1).optional(),
  limit: z.coerce.number().int().positive().max(100).default(20).optional(),
  sortBy: z.enum(["dueDate", "createdAt", "priority", "status", "title"]).default("dueDate").optional(),
  sortOrder: z.enum(["asc", "desc"]).default("asc").optional(),
  workspaceId: z.string().optional(),
  assignedToId: z.string().optional(),
});

export type GetMyTasksQuery = z.infer<typeof getMyTasksQuerySchema>;

export const assignmentEventsQuerySchema = z.object({
  since: z.string().optional(),
  limit: z.coerce.number().int().positive().max(100).default(50).optional(),
});

export type AssignmentEventsQuery = z.infer<typeof assignmentEventsQuerySchema>;
