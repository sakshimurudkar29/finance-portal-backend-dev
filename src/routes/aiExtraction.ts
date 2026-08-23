import { Router } from "express";
import { z } from "zod";
import { AppError } from "../shared/error";
import { riskExtractionService } from "../services/ai/riskExtraction.service";
import { timelineExtractionService } from "../services/ai/timelineExtraction.service";
import { decisionMakerExtractionService } from "../services/ai/decisionMakerExtraction.service";
import { competitorExtractionService } from "../services/ai/competitorExtraction.service";
import { requirementExtractionService } from "../services/ai/requirementExtraction.service";
import { nbaGenerationService } from "../services/ai/nbaGeneration.service";

export const aiExtractionRouter = Router();

const extractBodySchema = z.object({
  sourceText: z.string().min(1),
  sourceType: z.enum(["EMAIL", "WHATSAPP", "CALL", "MEETING"]),
});

/**
 * @openapi
 * /ai/risks/extract:
 *   post:
 *     tags: [AI Extraction]
 *     summary: Ad-hoc risk extraction (not persisted)
 *     description: Runs risk extraction on arbitrary text without saving results to any lead.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceText, sourceType]
 *             properties:
 *               sourceText:
 *                 type: string
 *               sourceType:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, CALL, MEETING]
 *     responses:
 *       200:
 *         description: Extracted risks
 *       400:
 *         description: Validation error
 */
aiExtractionRouter.post("/risks/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
    const risks = await riskExtractionService.extractRisks(sourceText, sourceType);
    return res.status(200).json({ risks });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ai/timeline/extract:
 *   post:
 *     tags: [AI Extraction]
 *     summary: Ad-hoc timeline extraction (not persisted)
 *     description: Runs timeline extraction on arbitrary text without saving results to any lead.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceText, sourceType]
 *             properties:
 *               sourceText:
 *                 type: string
 *               sourceType:
 *                 type: string
 *                 enum: [EMAIL, WHATSAPP, CALL, MEETING]
 *     responses:
 *       200:
 *         description: Extracted timeline (or null if none found)
 *       400:
 *         description: Validation error
 */
aiExtractionRouter.post("/timeline/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
    const timeline = await timelineExtractionService.extractTimeline(sourceText, sourceType);
    return res.status(200).json({ timeline });
  } catch (err) {
    return next(err);
  }
});

aiExtractionRouter.post("/decision-maker/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
    const decisionMaker = await decisionMakerExtractionService.extractDecisionMaker(sourceText, sourceType);
    return res.status(200).json({ decisionMaker });
  } catch (err) {
    return next(err);
  }
});

aiExtractionRouter.post("/competitor/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
    const competitors = await competitorExtractionService.extractCompetitors(sourceText, sourceType);
    return res.status(200).json({ competitors });
  } catch (err) {
    return next(err);
  }
});

aiExtractionRouter.post("/requirements/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
    const requirements = await requirementExtractionService.extractRequirements(sourceText, sourceType);
    return res.status(200).json({ requirements });
  } catch (err) {
    return next(err);
  }
});

aiExtractionRouter.post("/nba/generate", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
    const nextBestAction = await nbaGenerationService.generateNBA(sourceText, sourceType);
    return res.status(200).json({ nextBestAction });
  } catch (err) {
    return next(err);
  }
});