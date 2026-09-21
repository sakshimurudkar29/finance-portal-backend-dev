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
