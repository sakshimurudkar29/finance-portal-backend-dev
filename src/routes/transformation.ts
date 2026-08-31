// ────────────────────────────────────────────────────────────────────────────
// transformation.ts — Transformation Preview Route (D9)
// ────────────────────────────────────────────────────────────────────────────
//
// POST /integrations/:id/transform/preview
//   Accepts a sample value and an ordered array of transformation rules.
//   Returns the transformed output with a step-by-step execution trace.
//
// Mounted at /integrations in app.ts, protected by requireAuth + requireOrganization.
// ────────────────────────────────────────────────────────────────────────────

import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import {
  applyTransformations,
  TransformRuleType,
} from "../services/integration/transformation.service";

export const transformationRouter = Router();

// ── Zod Schemas ─────────────────────────────────────────────────────────────

const RULE_TYPES = [
  TransformRuleType.UPPERCASE,
  TransformRuleType.LOWERCASE,
  TransformRuleType.TRIM,
  TransformRuleType.PARSE_DATE,
  TransformRuleType.DEFAULT_VALUE,
  TransformRuleType.REGEX_REPLACE,
] as const;

const TransformRuleSchema = z.object({
  type: z.enum(RULE_TYPES),
  params: z.record(z.unknown()).optional(),
});

const PreviewRequestSchema = z.object({
  sampleValue: z.unknown().refine(
    (val) => val !== undefined,
    { message: "sampleValue is required" },
  ),
  rules: z
    .array(TransformRuleSchema)
    .min(1, "At least one transformation rule is required"),
});

// ── POST /:id/transform/preview ─────────────────────────────────────────────

/**
 * @openapi
 * /integrations/{id}/transform/preview:
 *   post:
 *     tags: [Integrations]
 *     summary: Preview transformation rules on a sample value
 *     description: |
 *       Accepts a sample value and an ordered array of transformation rules,
 *       executes the rules sequentially through the runtime engine, and returns
 *       the final transformed output together with a step-by-step execution
 *       trace. Use this endpoint to let users preview field-level
 *       transformations before saving them to a mapping configuration.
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
 *               - sampleValue
 *               - rules
 *             properties:
 *               sampleValue:
 *                 description: The value to transform (typically a string)
 *                 example: "  Hello World  "
 *               rules:
 *                 type: array
 *                 minItems: 1
 *                 description: Ordered list of transformation rules to apply
 *                 items:
 *                   type: object
 *                   required:
 *                     - type
 *                   properties:
 *                     type:
 *                       type: string
 *                       enum:
 *                         - UPPERCASE
 *                         - LOWERCASE
 *                         - TRIM
 *                         - PARSE_DATE
 *                         - DEFAULT_VALUE
 *                         - REGEX_REPLACE
 *                     params:
 *                       type: object
 *                       description: >
 *                         Rule-specific parameters. DEFAULT_VALUE requires
 *                         `{ defaultValue: "..." }`. REGEX_REPLACE requires
 *                         `{ pattern: "...", replacement: "..." }` and
 *                         optionally `{ flags: "gi" }`.
 *                       additionalProperties: true
 *           examples:
 *             trim-and-uppercase:
 *               summary: Trim then uppercase
 *               value:
 *                 sampleValue: "  hello world  "
 *                 rules:
 *                   - type: TRIM
 *                   - type: UPPERCASE
 *             default-value:
 *               summary: Apply a default value
 *               value:
 *                 sampleValue: ""
 *                 rules:
 *                   - type: DEFAULT_VALUE
 *                     params:
 *                       defaultValue: "N/A"
 *             regex-replace:
 *               summary: Regex replace digits
 *               value:
 *                 sampleValue: "Order #12345"
 *                 rules:
 *                   - type: REGEX_REPLACE
 *                     params:
 *                       pattern: "\\d+"
 *                       replacement: "***"
 *     responses:
 *       200:
 *         description: Transformation preview completed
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
 *                     originalValue:
 *                       description: The value before any rules were applied
 *                       example: "  hello world  "
 *                     transformedValue:
 *                       description: The final value after all rules
 *                       example: "HELLO WORLD"
 *                     steps:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           ruleIndex:
 *                             type: integer
 *                             example: 0
 *                           ruleType:
 *                             type: string
 *                             example: "TRIM"
 *                           output:
 *                             description: Value after this rule
 *                             example: "hello world"
 *                           success:
 *                             type: boolean
 *                             example: true
 *                           error:
 *                             type: string
 *                             nullable: true
 *                             description: Error message if the rule failed
 *                     appliedRulesCount:
 *                       type: integer
 *                       example: 2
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
transformationRouter.post(
  "/:id/transform/preview",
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

      const parseResult = PreviewRequestSchema.safeParse(req.body);
      if (!parseResult.success) {
        const errors = parseResult.error.errors.map((e) => ({
          path: e.path.join("."),
          message: e.message,
        }));

        logger.warn(
          { integrationId, organizationId, errors },
          "Transform preview request validation failed",
        );

        throw new AppError(
          ErrorCode.VALIDATION_ERROR,
          "Invalid request body for transformation preview.",
          400,
          { validationErrors: errors },
        );
      }

      const { sampleValue, rules } = parseResult.data;

      logger.info(
        {
          integrationId,
          organizationId,
          userId: req.user?.userId,
          ruleCount: rules.length,
        },
        "Transform preview requested",
      );

      const result = applyTransformations(sampleValue, rules);

      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);
