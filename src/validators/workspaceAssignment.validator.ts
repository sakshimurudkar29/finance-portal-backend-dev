import { z } from "zod";
import { TaskPriority } from "@prisma/client";

export const assignPageAsTaskSchema = z
  .object({
    assigneeType: z.enum(["DEPARTMENT", "USER"], {
      required_error: "assigneeType must be either 'DEPARTMENT' or 'USER'",
    }),
    targetDepartment: z.string().trim().min(1, "targetDepartment cannot be empty").optional(),
    targetUserId: z.string().cuid("Invalid targetUserId").optional(),
    title: z.string().trim().min(1, "Title cannot be empty").max(255).optional(),
    description: z.string().optional(),
    dueDate: z
      .string()
      .datetime({ message: "dueDate must be a valid ISO datetime" })
      .optional(),
    priority: z.nativeEnum(TaskPriority).default(TaskPriority.MEDIUM),
    metadata: z.record(z.any()).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.assigneeType === "DEPARTMENT" && !data.targetDepartment) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetDepartment"],
        message: "targetDepartment is required when assigneeType is 'DEPARTMENT'",
      });
    }

    if (data.assigneeType === "USER" && !data.targetUserId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetUserId"],
        message: "targetUserId is required when assigneeType is 'USER'",
      });
    }
  });

export type AssignPageAsTaskSchemaInput = z.infer<typeof assignPageAsTaskSchema>;

export const reassignTaskSchema = z
  .object({
    assigneeType: z.enum(["DEPARTMENT", "USER"], {
      required_error: "assigneeType must be either 'DEPARTMENT' or 'USER'",
    }),
    targetDepartment: z.string().trim().min(1, "targetDepartment cannot be empty").optional(),
    targetUserId: z.string().cuid("Invalid targetUserId").optional(),
    reason: z.string().trim().max(500).optional(),
    metadata: z.record(z.any()).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.assigneeType === "DEPARTMENT" && !data.targetDepartment) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetDepartment"],
        message: "targetDepartment is required when assigneeType is 'DEPARTMENT'",
      });
    }

    if (data.assigneeType === "USER" && !data.targetUserId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetUserId"],
        message: "targetUserId is required when assigneeType is 'USER'",
      });
    }
  });

export type ReassignTaskSchemaInput = z.infer<typeof reassignTaskSchema>;

export const bulkAssignTasksSchema = z
  .object({
    taskIds: z.array(z.string().cuid("Invalid taskId")).min(1, "At least one taskId is required"),
    assigneeType: z.enum(["DEPARTMENT", "USER"]),
    targetDepartment: z.string().trim().min(1).optional(),
    targetUserId: z.string().cuid().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.assigneeType === "DEPARTMENT" && !data.targetDepartment) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetDepartment"],
        message: "targetDepartment is required when assigneeType is 'DEPARTMENT'",
      });
    }

    if (data.assigneeType === "USER" && !data.targetUserId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetUserId"],
        message: "targetUserId is required when assigneeType is 'USER'",
      });
    }
  });

export type BulkAssignTasksSchemaInput = z.infer<typeof bulkAssignTasksSchema>;

export const csvTaskRowSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(255),
  description: z.string().optional(),
  assigneeType: z.enum(["DEPARTMENT", "USER"]).optional(),
  targetDepartment: z.string().trim().optional(),
  targetUserId: z.string().cuid().optional(),
  dueDate: z.string().datetime().optional(),
  priority: z.nativeEnum(TaskPriority).default(TaskPriority.MEDIUM),
});

export const importTasksFromCsvSchema = z.object({
  rows: z.array(csvTaskRowSchema).min(1, "At least one task row is required"),
  defaultProjectId: z.string().cuid().optional(),
});

export type ImportTasksFromCsvSchemaInput = z.infer<typeof importTasksFromCsvSchema>;
