import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { customer360ContextService } from "../../services/ai/customer360Context.service";
import { meetingPrepGenerationService } from "../../services/ai/meetingPrepGeneration.service";
import { logger } from "../../shared/logger";
import { requireAuth } from "../../middleware/auth";
import { Customer360Context } from "../../services/ai/customer360Context.service";

export const customer360AiRouter = Router();

const buildContextSchema = z.object({
  customerId: z.string().min(1),
  leadId: z.string().optional(),
  contactId: z.string().optional(),
  dealId: z.string().optional(),
  includeTimeline: z.boolean().optional(),
  includeGraph: z.boolean().optional(),
  includeWhatsApp: z.boolean().optional(),
});

const generateInsightsSchema = z.object({
  contextId: z.string(),
  version: z.string(),
  latencyMs: z.number(),
  boundedContext: z.object({
    profile: z.any(),
    recentTimeline: z.array(z.any()),
    graphRelationships: z.array(z.any()),
    whatsappContext: z.any().optional(),
  }),
});

const meetingPrepSchema = z.object({
  customerId: z.string().min(1),
  meetingMetadata: z.object({
    date: z.string().optional(),
    participants: z.array(z.string()).optional(),
    purpose: z.string().optional(),
    duration: z.number().optional()
  })
});

/**
 * @swagger
 * /internal/ai/customer360/context:
 *   post:
 *     summary: Build AI Context for Customer 360
 *     tags: [AI Customer 360]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               customerId:
 *                 type: string
 *               includeTimeline:
 *                 type: boolean
 *               includeGraph:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Bounded context successfully built
 */
customer360AiRouter.post(
  "/context",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payload = buildContextSchema.parse(req.body);
      const context = await customer360ContextService.buildCustomer360Context({
        ...payload,
        organizationId: req.user?.organizationId,
      });
      res.status(200).json(context);
    } catch (error) {
      logger.error({ err: error }, "Failed to build customer360 context");
      next(error);
    }
  }
);

/**
 * @swagger
 * /internal/ai/customer360/insights:
 *   post:
 *     summary: Generate insights from bounded Customer 360 context
 *     tags: [AI Customer 360]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Insights successfully generated
 */
customer360AiRouter.post(
  "/insights",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const context = generateInsightsSchema.parse(req.body) as Customer360Context;
      const insights = await customer360ContextService.generateInsights(context);
      res.status(200).json(insights);
    } catch (error) {
      logger.error({ err: error }, "Failed to generate customer360 insights");
      next(error);
    }
  }
);

/**
 * @swagger
 * /internal/ai/customer360/meeting-prep:
 *   post:
 *     summary: Generate meeting prep from customer ID and metadata
 *     tags: [AI Customer 360]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               customerId:
 *                 type: string
 *               meetingMetadata:
 *                 type: object
 *     responses:
 *       200:
 *         description: Meeting prep successfully generated
 */
customer360AiRouter.post(
  "/meeting-prep",
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { customerId, meetingMetadata } = meetingPrepSchema.parse(req.body);
      
      const context = await customer360ContextService.buildCustomer360Context({
        customerId,
        organizationId: req.user?.organizationId,
        includeTimeline: true,
        includeGraph: true
      });

      const meetingPrep = await meetingPrepGenerationService.generateMeetingPrep(
        context.boundedContext,
        meetingMetadata
      );
      
      res.status(200).json(meetingPrep);
    } catch (error) {
      logger.error({ err: error }, "Failed to generate meeting prep");
      next(error);
    }
  }
);
