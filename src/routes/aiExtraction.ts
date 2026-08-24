<<<<<<< HEAD
import { Response, Router } from "express";
import { z } from "zod";
import { AppError } from "../shared/error";
import { leadIntelligenceService } from "../services/ai/leadIntelligence.service";

export const aiExtractionRouter = Router();

const sendExtraction = (res: Response, key: string, result: unknown) => {
  if (result && typeof result === "object" && (result as { fallback?: boolean }).fallback) {
    return res.status(200).json(result);
  }
  return res.status(200).json({ [key]: result });
};

=======
import { Router } from "express";
import { z } from "zod";
import { AppError } from "../shared/error";
import { riskExtractionService } from "../services/ai/riskExtraction.service";
import { timelineExtractionService } from "../services/ai/timelineExtraction.service";
import { decisionMakerExtractionService } from "../services/ai/decisionMakerExtraction.service";
import { competitorExtractionService } from "../services/ai/competitorExtraction.service";
import { requirementsExtractionService } from "../services/ai/requirementsExtraction.service";
import { nbaGenerationService } from "../services/ai/nbaGeneration.service";

export const aiExtractionRouter = Router();

>>>>>>> ba2fe54 (add Integration domain schema foundation)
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
<<<<<<< HEAD
    const risks = await leadIntelligenceService.extractRisks(sourceText, sourceType);
    return sendExtraction(res, "risks", risks);
=======
    const risks = await riskExtractionService.extractRisks(sourceText, sourceType);
    return res.status(200).json({ risks });
>>>>>>> ba2fe54 (add Integration domain schema foundation)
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
<<<<<<< HEAD
    const timeline = await leadIntelligenceService.extractTimeline(sourceText, sourceType);
    return sendExtraction(res, "timeline", timeline);
=======
    const timeline = await timelineExtractionService.extractTimeline(sourceText, sourceType);
    return res.status(200).json({ timeline });
>>>>>>> ba2fe54 (add Integration domain schema foundation)
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ai/decision-maker/extract:
 *   post:
 *     tags: [AI Extraction]
 *     summary: Classify a participant's purchasing authority
 *     description: Classifies a participant's authority (Influencer, Decision Maker, or Budget Holder) based on their job title and conversational context.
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
 *         description: Classified decision-maker authority
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 decisionMaker:
 *                   type: object
 *                   properties:
 *                     authority:
 *                       type: string
 *                       enum: [INFLUENCER, DECISION_MAKER, BUDGET_HOLDER, UNKNOWN]
 *                     evidence:
 *                       type: string
 *                     confidence:
 *                       type: number
 *                       minimum: 0
 *                       maximum: 1
 *       400:
 *         description: Validation error
 *       401:
 *         description: Missing or invalid authentication token
 *       500:
 *         description: LLM output could not be parsed/validated
 */
aiExtractionRouter.post("/decision-maker/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
<<<<<<< HEAD
    const decisionMaker = await leadIntelligenceService.extractDecisionMaker(sourceText, sourceType);
    return sendExtraction(res, "decisionMaker", decisionMaker);
=======
    const decisionMaker = await decisionMakerExtractionService.extractDecisionMaker(sourceText, sourceType);
    return res.status(200).json({ decisionMaker });
>>>>>>> ba2fe54 (add Integration domain schema foundation)
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ai/competitor/extract:
 *   post:
 *     tags: [AI Extraction]
 *     summary: Identify competitor mentions and their impact
 *     description: Identifies mentions of competitors in the text and classifies their impact on the deal (Positive, Neutral, Negative, or Blocking).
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
 *         description: Extracted competitor mentions
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 competitors:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       name:
 *                         type: string
 *                       impact:
 *                         type: string
 *                         enum: [POSITIVE, NEUTRAL, NEGATIVE, BLOCKING]
 *                       context:
 *                         type: string
 *                       confidence:
 *                         type: number
 *                         minimum: 0
 *                         maximum: 1
 *       400:
 *         description: Validation error
 *       401:
 *         description: Missing or invalid authentication token
 *       500:
 *         description: LLM output could not be parsed/validated
 */
aiExtractionRouter.post("/competitor/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
<<<<<<< HEAD
    const competitors = await leadIntelligenceService.extractCompetitors(sourceText, sourceType);
    return sendExtraction(res, "competitors", competitors);
=======
    const competitors = await competitorExtractionService.extractCompetitors(sourceText, sourceType);
    return res.status(200).json({ competitors });
>>>>>>> ba2fe54 (add Integration domain schema foundation)
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ai/requirements/extract:
 *   post:
 *     tags: [AI Extraction]
 *     summary: Extract product/service requirements
 *     description: Pulls out specific product or service requirements from the text and categorizes their status (Mentioned, Confirmed, or Blocker).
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
 *         description: Extracted requirements
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 requirements:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       requirement:
 *                         type: string
 *                       status:
 *                         type: string
 *                         enum: [MENTIONED, CONFIRMED, BLOCKER]
 *                       evidence:
 *                         type: string
 *                       confidence:
 *                         type: number
 *                         minimum: 0
 *                         maximum: 1
 *       400:
 *         description: Validation error
 *       401:
 *         description: Missing or invalid authentication token
 *       500:
 *         description: LLM output could not be parsed/validated
 */
aiExtractionRouter.post("/requirements/extract", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
<<<<<<< HEAD
    const requirements = await leadIntelligenceService.extractRequirements(sourceText, sourceType);
    return sendExtraction(res, "requirements", requirements);
=======
    const requirements = await requirementsExtractionService.extractRequirements(sourceText, sourceType);
    return res.status(200).json({ requirements });
>>>>>>> ba2fe54 (add Integration domain schema foundation)
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /ai/nba/generate:
 *   post:
 *     tags: [AI Extraction]
 *     summary: Generate the single Next Best Action for a lead
 *     description: Analyzes the context to recommend exactly ONE concrete Next Best Action (NBA) to take with the lead (e.g. "call about pricing concern").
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
 *         description: Recommended next best action
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 nextBestAction:
 *                   type: object
 *                   properties:
 *                     actionType:
 *                       type: string
 *                       example: call
 *                     specificMessage:
 *                       type: string
 *                       example: "schedule a call to discuss pricing flexibility and potential discount options"
 *                     reason:
 *                       type: string
 *                     confidence:
 *                       type: number
 *                       minimum: 0
 *                       maximum: 1
 *       400:
 *         description: Validation error
 *       401:
 *         description: Missing or invalid authentication token
 *       500:
 *         description: LLM output could not be parsed/validated
 */
aiExtractionRouter.post("/nba/generate", async (req, res, next) => {
  try {
    const { sourceText, sourceType } = extractBodySchema.parse(req.body);
<<<<<<< HEAD
    const nextBestAction = await leadIntelligenceService.generateNBA(sourceText, sourceType);
    return sendExtraction(res, "nextBestAction", nextBestAction);
  } catch (err) {
    return next(err);
  }
});
=======
    const nextBestAction = await nbaGenerationService.generateNextBestAction(sourceText, sourceType);
    return res.status(200).json({ nextBestAction });
  } catch (err) {
    return next(err);
  }
});
>>>>>>> ba2fe54 (add Integration domain schema foundation)
