import { z } from "zod";

export const mappingStatusEnum = z.enum(["ACTIVE", "INACTIVE", "PENDING", "ERROR"]);
export type MappingStatus = z.infer<typeof mappingStatusEnum>;

export const mappingStatusSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.toUpperCase() : val),
  mappingStatusEnum
);

export const noneTransformationSchema = z.object({
  type: z.literal("none"),
});

export const trimTransformationSchema = z.object({
  type: z.literal("trim"),
});

export const uppercaseTransformationSchema = z.object({
  type: z.literal("uppercase"),
});

export const lowercaseTransformationSchema = z.object({
  type: z.literal("lowercase"),
});

export const dateFormatTransformationSchema = z.object({
  type: z.literal("date_format"),
  outputFormat: z.string().min(1, "outputFormat is required for date_format transformation"),
  inputFormat: z.string().optional(),
  timezone: z.string().optional(),
});

export const phoneNormalizeTransformationSchema = z.object({
  type: z.literal("phone_normalize"),
  defaultCountry: z.string().optional(),
  format: z.enum(["E164", "NATIONAL", "DIGITS"]).optional(),
});

export const splitTransformationSchema = z.object({
  type: z.literal("split"),
  delimiter: z.string({ required_error: "delimiter is required for split transformation" }),
  index: z.number().int().min(0).optional(),
});

export const combineTransformationSchema = z.object({
  type: z.literal("combine"),
  separator: z.string({ required_error: "separator is required for combine transformation" }),
});

export const defaultTransformationSchema = z.object({
  type: z.literal("default"),
  value: z.any().optional(),
  defaultValue: z.any().optional(),
});

export const transformationSchema = z.discriminatedUnion("type", [
  noneTransformationSchema,
  trimTransformationSchema,
  uppercaseTransformationSchema,
  lowercaseTransformationSchema,
  dateFormatTransformationSchema,
  phoneNormalizeTransformationSchema,
  splitTransformationSchema,
  combineTransformationSchema,
  defaultTransformationSchema,
]);

export type TransformationConfig = z.infer<typeof transformationSchema>;

export const previewTransformationSchema = z.object({
  transformation: transformationSchema,
  value: z.any(),
});

export type PreviewTransformationInput = z.infer<typeof previewTransformationSchema>;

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

