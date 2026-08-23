import { Router } from "express";
import { evaluationService } from "../../services/ai/evaluation.service";
import { z } from "zod";

export const aiEvaluationsRouter = Router();

/**
 * @swagger
 * /api/ai/evaluations/run:
 *   post:
 *     tags: [AI Evaluation]
 *     summary: Run the golden-dataset evaluation pipeline
 *     description: Queues an asynchronous evaluation of the organization's labeled examples.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       202:
 *         description: Evaluation run queued
 *       400:
 *         description: No labeled examples are available
 */
aiEvaluationsRouter.post("/run", async (req, res, next) => {
  try {
    const report = await evaluationService.runEvaluationPipeline(req.user!.organizationId!);
    res.status(202).json(report);
  } catch (err) { next(err); }
});

/**
 * @swagger
 * /api/ai/evaluations/golden-dataset:
 *   post:
 *     tags: [AI Evaluation]
 *     summary: Add a labeled golden-dataset example
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [sourceText, sourceType]
 *             properties:
 *               sourceText: { type: string, example: "We need a demo before next month." }
 *               sourceType: { type: string, enum: [EMAIL, WHATSAPP, CALL, MEETING] }
 *               expectedIntent: { type: string, example: HIGH }
 *               expectedBudget: { type: string, example: "50000 INR" }
 *               expectedTimeline: { type: string, example: "Next month" }
 *               metadata: { type: object, additionalProperties: true }
 *     responses:
 *       201: { description: Golden example saved }
 *       400: { description: Validation error }
 */
aiEvaluationsRouter.post("/golden-dataset", async (req, res, next) => {
  try {
    const body = z.object({ sourceText: z.string().min(1), sourceType: z.enum(["EMAIL", "WHATSAPP", "CALL", "MEETING"]), expectedIntent: z.string().optional(), expectedBudget: z.string().optional(), expectedTimeline: z.string().optional(), metadata: z.record(z.unknown()).optional() }).parse(req.body);
    const example = await evaluationService.addGoldenDatasetExample(req.user!.organizationId!, body);
    res.status(201).json(example);
  } catch (err) { next(err); }
});

/**
 * @swagger
 * /api/ai/evaluations/results:
 *   get:
 *     tags: [AI Evaluation]
 *     summary: Get the latest evaluation metrics
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Latest run, including precision, recall, timeline accuracy, NBA usefulness, evidence rate, and confidence calibration.
 */
aiEvaluationsRouter.get("/results", async (req, res, next) => {
  try {
    const results = await evaluationService.getLatestResults(req.user!.organizationId!);
    res.status(200).json(results);
  } catch (err) { next(err); }
});
