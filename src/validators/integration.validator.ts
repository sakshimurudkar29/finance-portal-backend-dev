import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  IntegrationAuthType,
  IntegrationCategory,
  IntegrationProvider,
  IntegrationStatus,
} from "../types/integration";

/**
 * Validates external URLs.
 * Enforces http:// or https:// protocol, rejecting malformed, protocol-relative, or dangerous URLs.
 */
export const httpUrlSchema = z
  .string({ invalid_type_error: "URL must be a string" })
  .trim()
  .min(1, "URL cannot be empty")
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          Boolean(parsed.hostname) &&
          !val.startsWith("//")
        );
      } catch {
        return false;
      }
    },
    { message: "Invalid URL. Must be a valid HTTP or HTTPS URL with hostname." }
  );

/**
 * Validates optional external URLs (allows undefined/null/empty string omitted).
 */
export const optionalHttpUrlSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((val) => (val === "" ? undefined : val))
  .refine(
    (val) => {
      if (!val) return true;
      try {
        const parsed = new URL(val);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          Boolean(parsed.hostname) &&
          !val.startsWith("//")
        );
      } catch {
        return false;
      }
    },
    { message: "Invalid URL. Must be a valid HTTP or HTTPS URL with hostname." }
  );

/**
 * Integration Provider Enum Validator
 */
export const integrationProviderSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.toUpperCase() : val),
  z.nativeEnum(IntegrationProvider, {
    errorMap: () => ({
      message: `Invalid provider. Supported providers: ${Object.values(IntegrationProvider).join(", ")}`,
    }),
  })
);

/**
 * Integration Status Enum Validator
 */
export const integrationStatusSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.toUpperCase() : val),
  z.nativeEnum(IntegrationStatus, {
    errorMap: () => ({
      message: `Invalid status. Must be one of: ${Object.values(IntegrationStatus).join(", ")}`,
    }),
  })
);

/**
 * Integration Category Enum Validator
 */
export const integrationCategorySchema = z.preprocess(
  (val) => (typeof val === "string" ? val.toUpperCase() : val),
  z.nativeEnum(IntegrationCategory, {
    errorMap: () => ({
      message: `Invalid category. Must be one of: ${Object.values(IntegrationCategory).join(", ")}`,
    }),
  })
);

/**
 * Integration Authentication Type Enum Validator
 */
export const integrationAuthTypeSchema = z.preprocess(
  (val) => (typeof val === "string" ? val.toUpperCase() : val),
  z.nativeEnum(IntegrationAuthType, {
    errorMap: () => ({
      message: `Unsupported authentication method. Supported methods: ${Object.values(IntegrationAuthType).join(", ")}`,
    }),
  })
);

/**
 * Path parameter validation for endpoints requiring an integration ID
 */
export const integrationIdParamSchema = z.object({
  id: z
    .string({ required_error: "Integration ID is required." })
    .trim()
    .min(1, "Integration ID cannot be empty.")
    .max(128, "Integration ID is too long."),
});

/**
 * Path parameter validation for endpoints requiring a provider name
 */
export const providerParamSchema = z.object({
  provider: integrationProviderSchema,
});

/**
 * Query parameter validation for OAuth callback
 */
export const oauthCallbackQuerySchema = z.object({
  code: z
    .string({ required_error: "OAuth authorization code is required." })
    .trim()
    .min(1, "OAuth code cannot be empty."),
  state: z
    .string({ required_error: "OAuth state parameter is required." })
    .trim()
    .min(1, "OAuth state cannot be empty."),
});

/**
 * Query parameter validation for listing integrations
 */
export const listIntegrationsQuerySchema = z
  .object({
    status: integrationStatusSchema.optional(),
    category: integrationCategorySchema.optional(),
    provider: integrationProviderSchema.optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
    offset: z.coerce.number().int().nonnegative().optional(),
  })
  .optional();

/**
 * Dynamic configuration object validator that recursively checks known URL fields
 */
export const integrationConfigSchema = z
  .record(z.unknown())
  .optional()
  .nullable()
  .refine(
    (config) => {
      if (!config || typeof config !== "object") return true;
      const urlKeys = [
        "baseUrl",
        "instanceUrl",
        "redirectUri",
        "webhookUrl",
        "callbackUrl",
        "url",
        "endpointUrl",
      ];
      for (const key of urlKeys) {
        const val = (config as Record<string, unknown>)[key];
        if (typeof val === "string" && val.trim().length > 0) {
          try {
            const parsed = new URL(val);
            if (
              (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
              !parsed.hostname ||
              val.startsWith("//")
            ) {
              return false;
            }
          } catch {
            return false;
          }
        }
      }
      return true;
    },
    { message: "Config contains one or more invalid URLs (must use http:// or https:// with valid hostname)." }
  );

/**
 * Request body validator for POST /api/integrations (Direct creation)
 */
export const createIntegrationSchema = z.object({
  provider: integrationProviderSchema,
  name: z
    .string()
    .trim()
    .min(1, "Integration name cannot be empty.")
    .max(100, "Integration name cannot exceed 100 characters.")
    .optional(),
  category: integrationCategorySchema.optional(),
  authType: integrationAuthTypeSchema.optional(),
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  webhookSecret: z.string().trim().optional(),
  password: z.string().trim().optional(),
  customSecrets: z.record(z.string()).optional(),
  baseUrl: optionalHttpUrlSchema,
  config: integrationConfigSchema,
  redirectUri: optionalHttpUrlSchema,
});

/**
 * Request body validator for POST /api/integrations/:provider/connect
 */
export const connectIntegrationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Integration name cannot be empty.")
    .max(100, "Integration name cannot exceed 100 characters.")
    .optional(),
  authType: integrationAuthTypeSchema.optional(),
  apiKey: z.string().trim().optional(),
  apiSecret: z.string().trim().optional(),
  webhookSecret: z.string().trim().optional(),
  password: z.string().trim().optional(),
  customSecrets: z.record(z.string()).optional(),
  baseUrl: optionalHttpUrlSchema,
  config: integrationConfigSchema,
  redirectUri: optionalHttpUrlSchema,
});

/**
 * Request body validator for PATCH /api/integrations/:id
 */
export const updateIntegrationSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Integration name cannot be empty.")
      .max(100, "Integration name cannot exceed 100 characters.")
      .optional(),
    isEnabled: z.boolean({ invalid_type_error: "isEnabled must be a boolean." }).optional(),
    status: integrationStatusSchema.optional(),
    config: integrationConfigSchema,
    apiKey: z.string().trim().optional(),
    apiSecret: z.string().trim().optional(),
    webhookSecret: z.string().trim().optional(),
    password: z.string().trim().optional(),
    customSecrets: z.record(z.string()).optional(),
  })
  .strict({ message: "Unrecognized fields in update payload." });

/**
 * Request body validator for POST /api/integrations/:id/reconnect
 */
export const reconnectIntegrationSchema = z
  .object({
    apiKey: z.string().trim().optional(),
    apiSecret: z.string().trim().optional(),
    webhookSecret: z.string().trim().optional(),
    password: z.string().trim().optional(),
    customSecrets: z.record(z.string()).optional(),
    baseUrl: optionalHttpUrlSchema,
    config: integrationConfigSchema,
    redirectUri: optionalHttpUrlSchema,
  })
  .optional();

/**
 * Request body validator for POST /api/integrations/:id/rotate-credentials
 */
export const rotateCredentialsSchema = z
  .object({
    apiKey: z.string().trim().optional(),
    accessToken: z.string().trim().optional(),
    refreshToken: z.string().trim().optional(),
    webhookSecret: z.string().trim().optional(),
    clientSecret: z.string().trim().optional(),
    password: z.string().trim().optional(),
    customSecrets: z.record(z.string()).optional(),
    tokenExpiresAt: z
      .string()
      .datetime({ message: "tokenExpiresAt must be a valid ISO 8601 datetime string." })
      .optional(),
  })
  .refine(
    (data) =>
      Boolean(
        data.apiKey ||
          data.accessToken ||
          data.refreshToken ||
          data.webhookSecret ||
          data.clientSecret ||
          data.password ||
          (data.customSecrets && Object.keys(data.customSecrets).length > 0)
      ),
    { message: "At least one credential or secret field must be provided for rotation." }
  );

/**
 * Request body validator for POST /api/integrations/:id/execute
 */
export const executeConnectorSchema = z.object({
  action: z
    .string({ required_error: "Action name is required." })
    .trim()
    .min(1, "Action name cannot be empty.")
    .max(100, "Action name cannot exceed 100 characters."),
  payload: z.unknown().optional(),
});

/**
 * Express validation middleware generator for routes.
 * Parses params, query, and body and attaches typed, validated outputs.
 */
export function validateRequest(schemas: {
  params?: z.ZodTypeAny;
  query?: z.ZodTypeAny;
  body?: z.ZodTypeAny;
}) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schemas.params) {
        req.params = schemas.params.parse(req.params);
      }
      if (schemas.query) {
        req.query = schemas.query.parse(req.query);
      }
      if (schemas.body) {
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export type CreateIntegrationInput = z.infer<typeof createIntegrationSchema>;
export type ConnectIntegrationInput = z.infer<typeof connectIntegrationSchema>;
export type UpdateIntegrationInput = z.infer<typeof updateIntegrationSchema>;
export type ReconnectIntegrationInput = z.infer<typeof reconnectIntegrationSchema>;
export type RotateCredentialsInput = z.infer<typeof rotateCredentialsSchema>;
export type ExecuteConnectorInput = z.infer<typeof executeConnectorSchema>;
export type IntegrationIdParamInput = z.infer<typeof integrationIdParamSchema>;
export type ProviderParamInput = z.infer<typeof providerParamSchema>;
export type OAuthCallbackQueryInput = z.infer<typeof oauthCallbackQuerySchema>;
export type ListIntegrationsQueryInput = z.infer<typeof listIntegrationsQuerySchema>;

