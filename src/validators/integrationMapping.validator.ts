import { z } from "zod";

export const mappingStatusEnum = z.enum(["ACTIVE", "INACTIVE", "PENDING", "ERROR"]);
export type MappingStatus = z.infer<typeof mappingStatusEnum>;

export const mappingStatusSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.toUpperCase() : val),
  mappingStatusEnum
);

export const transformationSchema = z.object({
  type: z.string().min(1, "Transformation type is required"),
  config: z.record(z.any()).optional(),
  defaultValue: z.any().optional(),
}).passthrough();

export type TransformationConfig = z.infer<typeof transformationSchema>;

export const createMappingSchema = z.object({
  sourceEntity: z.string({ required_error: "sourceEntity is required" }).trim().min(1, "sourceEntity cannot be empty"),
  sourceField: z.string({ required_error: "sourceField is required" }).trim().min(1, "sourceField cannot be empty"),
  targetEntity: z.string({ required_error: "targetEntity is required" }).trim().min(1, "targetEntity cannot be empty"),
  targetField: z.string({ required_error: "targetField is required" }).trim().min(1, "targetField cannot be empty"),
  status: mappingStatusSchema.optional().default("ACTIVE"),
  confidence: z
    .number({ invalid_type_error: "confidence must be a number" })
    .min(0, "confidence must be >= 0")
    .max(1, "confidence must be <= 1")
    .optional()
    .default(1.0),
  required: z.boolean().optional(),
  transformation: transformationSchema.optional().default({ type: "none" }),
});

export type CreateMappingInput = z.infer<typeof createMappingSchema>;

export const updateMappingSchema = z
  .object({
    sourceEntity: z.string().trim().min(1).optional(),
    sourceField: z.string().trim().min(1).optional(),
    targetEntity: z.string().trim().min(1).optional(),
    targetField: z.string().trim().min(1).optional(),
    status: mappingStatusSchema.optional(),
    confidence: z
      .number({ invalid_type_error: "confidence must be a number" })
      .min(0, "confidence must be >= 0")
      .max(1, "confidence must be <= 1")
      .optional(),
    required: z.boolean().optional(),
    transformation: transformationSchema.optional(),
  })
  .strict();

export type UpdateMappingInput = z.infer<typeof updateMappingSchema>;

export const mappingIdParamSchema = z.object({
  id: z.string().trim().min(1, "Integration ID is required"),
  mappingId: z.string().trim().min(1, "Mapping ID is required"),
});

export const listMappingsQuerySchema = z.object({
  sourceEntity: z.string().optional(),
  targetEntity: z.string().optional(),
  status: mappingStatusSchema.optional(),
});

