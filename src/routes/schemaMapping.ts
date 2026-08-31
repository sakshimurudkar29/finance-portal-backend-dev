// ────────────────────────────────────────────────────────────────────────────
// schemaMapping.ts — Schema Discovery & Mapping Routes (D8)
// ────────────────────────────────────────────────────────────────────────────
//
// POST /integrations/:id/schema/discover  — Infer schema from sample payload
// POST /integrations/:id/schema/mapping   — Save field mapping configuration
// GET  /integrations/:id/schema/mapping   — Retrieve active mappings
//
// Mounted at /integrations in app.ts, protected by requireAuth + requireOrganization.
// ────────────────────────────────────────────────────────────────────────────

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { SyncDirection } from "@prisma/client";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import {
  discoverSchema,
  saveMapping,
  getMappings,
} from "../services/integration/schemaMapping.service";

export const schemaMappingRouter = Router();

// ── Zod Schemas ─────────────────────────────────────────────────────────────

const DiscoverRequestSchema = z.object({
  samplePayload: z.unknown().refine(
    (val) => val !== undefined && val !== null,
    { message: "samplePayload must be a non-null JSON value" },
  ),
});

const FieldMappingEntrySchema = z.object({
  sourceField: z.string().min(1, "sourceField is required"),
  targetField: z.string().min(1, "targetField is required"),
  transform: z
    .enum(["lowercase", "uppercase", "trim", "none"])
    .optional(),
  defaultValue: z.string().nullable().optional(),
});

const VALID_DIRECTIONS: readonly SyncDirection[] = [
  "INBOUND",
  "OUTBOUND",
  "BIDIRECTIONAL",
] as const;

const SaveMappingRequestSchema = z.object({
  sourceEntity: z.string().min(1, "sourceEntity is required"),
  targetEntity: z.string().min(1, "targetEntity is required"),
  direction: z.enum(VALID_DIRECTIONS as unknown as [string, ...string[]]).default("INBOUND"),
  fieldMappings: z
    .array(FieldMappingEntrySchema)
    .min(1, "At least one field mapping is required"),
  transformRules: z.record(z.unknown()).nullable().optional(),
  filterConfig: z.record(z.unknown()).nullable().optional(),
});

// ── POST /:id/schema/discover ───────────────────────────────────────────────

/**
 * @openapi
 * /integrations/{id}/schema/discover:
 *   post:
 *     tags: [Integrations]
 *     summary: Discover schema from a sample payload
 *     description: |
 *       Accepts a representative JSON payload from a third-party system and
 *       infers all available fields with their types. Returns a flat list
 *       that the frontend can render as a mapping source picker.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Integration ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - samplePayload
 *             properties:
 *               samplePayload:
 *                 description: A representative JSON object from the external system
 *                 example:
 *                   id: "ext-123"
 *                   properties:
 *                     email: "jane@example.com"
 *                     firstname: "Jane"
 *                     lastname: "Doe"
 *                     company: "Acme Inc"
 *     responses:
 *       200:
 *         description: Schema inferred successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     totalFields:
 *                       type: integer
 *                       example: 6
 *                     inferredAt:
 *                       type: string
 *                       format: date-time
 *                     fields:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           path:
 *                             type: string
 *                             example: "properties.email"
 *                           type:
 *                             type: string
 *                             enum: [string, number, boolean, object, array, "null"]
 *                           example:
 *                             type: string
 *                             nullable: true
 *                             example: "jane@example.com"
 *                           isNested:
 *                             type: boolean
 *                             example: false
 *       400:
 *         description: Invalid request body
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Missing or invalid authentication token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Organization context required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
schemaMappingRouter.post(
  "/:id/schema/discover",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const integrationId = req.params.id;
      const organizationId = req.user?.organizationId;

      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required.",
          403,
        );
      }

      const parseResult = DiscoverRequestSchema.safeParse(req.body);
      if (!parseResult.success) {
        const errors = parseResult.error.errors.map((e) => ({
          path: e.path.join("."),
          message: e.message,
        }));

        logger.warn(
          { integrationId, organizationId, errors },
          "Schema discover request validation failed",
        );

        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid request body for schema discovery.",
          400,
          { validationErrors: errors },
        );
      }

      const { samplePayload } = parseResult.data;

      logger.info(
        { integrationId, organizationId, userId: req.user?.userId },
        "Schema discovery requested",
      );

      const result = discoverSchema(samplePayload);

      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);

// ── POST /:id/schema/mapping ────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/{id}/schema/mapping:
 *   post:
 *     tags: [Integrations]
 *     summary: Save field mapping configuration
 *     description: |
 *       Creates or updates a field mapping that defines how external fields
 *       map to the corresponding Zyoris entity columns. Uses an upsert
 *       keyed on (orgId, integrationId, sourceEntity, targetEntity, direction).
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Integration ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - sourceEntity
 *               - targetEntity
 *               - fieldMappings
 *             properties:
 *               sourceEntity:
 *                 type: string
 *                 example: "hubspot_contacts"
 *                 description: The entity name in the external system
 *               targetEntity:
 *                 type: string
 *                 example: "leads"
 *                 description: The entity name in the Zyoris database
 *               direction:
 *                 type: string
 *                 enum: [INBOUND, OUTBOUND, BIDIRECTIONAL]
 *                 default: INBOUND
 *                 description: Sync direction
 *               fieldMappings:
 *                 type: array
 *                 minItems: 1
 *                 items:
 *                   type: object
 *                   required:
 *                     - sourceField
 *                     - targetField
 *                   properties:
 *                     sourceField:
 *                       type: string
 *                       example: "properties.email"
 *                     targetField:
 *                       type: string
 *                       example: "email"
 *                     transform:
 *                       type: string
 *                       enum: [lowercase, uppercase, trim, none]
 *                     defaultValue:
 *                       type: string
 *                       nullable: true
 *               transformRules:
 *                 type: object
 *                 nullable: true
 *                 description: Optional global transform rules
 *               filterConfig:
 *                 type: object
 *                 nullable: true
 *                 description: Optional filter configuration
 *     responses:
 *       200:
 *         description: Mapping saved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                       example: "clxyz123abc"
 *                     integrationId:
 *                       type: string
 *                     sourceEntity:
 *                       type: string
 *                     targetEntity:
 *                       type: string
 *                     direction:
 *                       type: string
 *                       enum: [INBOUND, OUTBOUND, BIDIRECTIONAL]
 *                     fieldMappings:
 *                       type: array
 *                       items:
 *                         type: object
 *                     isActive:
 *                       type: boolean
 *                     createdAt:
 *                       type: string
 *                       format: date-time
 *                     updatedAt:
 *                       type: string
 *                       format: date-time
 *       400:
 *         description: Invalid request body
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       401:
 *         description: Missing or invalid authentication token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Organization context required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       404:
 *         description: Integration not found in this organization
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
schemaMappingRouter.post(
  "/:id/schema/mapping",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const integrationId = req.params.id;
      const organizationId = req.user?.organizationId;

      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required.",
          403,
        );
      }

      const parseResult = SaveMappingRequestSchema.safeParse(req.body);
      if (!parseResult.success) {
        const errors = parseResult.error.errors.map((e) => ({
          path: e.path.join("."),
          message: e.message,
        }));

        logger.warn(
          { integrationId, organizationId, errors },
          "Save mapping request validation failed",
        );

        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid request body for field mapping.",
          400,
          { validationErrors: errors },
        );
      }

      const body = parseResult.data;

      logger.info(
        {
          integrationId,
          organizationId,
          userId: req.user?.userId,
          sourceEntity: body.sourceEntity,
          targetEntity: body.targetEntity,
        },
        "Save mapping requested",
      );

      const mapping = await saveMapping({
        organizationId,
        integrationId,
        sourceEntity: body.sourceEntity,
        targetEntity: body.targetEntity,
        direction: body.direction as SyncDirection,
        fieldMappings: body.fieldMappings,
        transformRules: body.transformRules ?? null,
        filterConfig: body.filterConfig ?? null,
      });

      if (!mapping) {
        throw AppError.notFound(
          `Integration ${integrationId} not found in this organization.`,
        );
      }

      res.status(200).json({ success: true, data: mapping });
    } catch (error) {
      next(error);
    }
  },
);

// ── GET /:id/schema/mapping ─────────────────────────────────────────────────

/**
 * @openapi
 * /integrations/{id}/schema/mapping:
 *   get:
 *     tags: [Integrations]
 *     summary: Retrieve active field mappings
 *     description: Returns all active IntegrationMapping records for the given integration.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Integration ID
 *     responses:
 *       200:
 *         description: Mappings retrieved
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       integrationId:
 *                         type: string
 *                       sourceEntity:
 *                         type: string
 *                       targetEntity:
 *                         type: string
 *                       direction:
 *                         type: string
 *                         enum: [INBOUND, OUTBOUND, BIDIRECTIONAL]
 *                       fieldMappings:
 *                         type: array
 *                         items:
 *                           type: object
 *                       isActive:
 *                         type: boolean
 *                       createdAt:
 *                         type: string
 *                         format: date-time
 *                       updatedAt:
 *                         type: string
 *                         format: date-time
 *       401:
 *         description: Missing or invalid authentication token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       403:
 *         description: Organization context required
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
schemaMappingRouter.get(
  "/:id/schema/mapping",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const integrationId = req.params.id;
      const organizationId = req.user?.organizationId;

      if (!organizationId) {
        throw new AppError(
          ErrorCode.ORGANIZATION_REQUIRED,
          "Organization context is required.",
          403,
        );
      }

      const mappings = await getMappings(organizationId, integrationId);

      res.status(200).json({ success: true, data: mappings });
    } catch (error) {
      next(error);
    }
  },
);
