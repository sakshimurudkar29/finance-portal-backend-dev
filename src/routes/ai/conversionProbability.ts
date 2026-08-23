import { Router } from "express";
import { conversionModelService } from "../../services/ai/conversionModel.service";

export const aiConversionRouter = Router();

/**
 * @swagger
 * /api/ai/conversion-probability/{leadId}:
 *   get:
 *     tags: [AI Conversion]
 *     summary: Get a lead's conversion probability
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - in: path
 *         name: leadId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: READY with a probability once 200 outcomes exist, otherwise COLLECTING_DATA.
 */
aiConversionRouter.get("/:leadId", async (req, res, next) => {
  try {
    const result = await conversionModelService.getConversionProbability(req.user!.organizationId!, req.params.leadId);
    res.status(200).json(result);
  } catch (err) { next(err); }
});

/**
 * @swagger
 * /api/ai/conversion-probability/train:
 *   post:
 *     tags: [AI Conversion]
 *     summary: Queue conversion-model retraining
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       202:
 *         description: Training job queued. It records FAILED if fewer than 200 won/lost outcomes exist.
 */
aiConversionRouter.post("/train", async (req, res, next) => {
  try {
    const result = await conversionModelService.triggerRetraining(req.user!.organizationId!);
    res.status(202).json(result);
  } catch (err) { next(err); }
});
