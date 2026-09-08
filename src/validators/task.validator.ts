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
});

export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const bulkUpdateTasksSchema = z.object({
  taskIds: z
    .array(z.string().min(1, "Task ID cannot be empty"))
    .min(1, "At least 1 task ID is required")
    .max(100, "Maximum 100 tasks can be updated at once"),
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
});

export type BulkUpdateTasksInput = z.infer<typeof bulkUpdateTasksSchema>;

