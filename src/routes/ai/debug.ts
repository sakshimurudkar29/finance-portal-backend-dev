import { Router } from "express";
import { withFailureIsolation } from "../../services/ai/leadIntelligence.service";
export const aiDebugRouter = Router();

/**
 * @swagger
 * /api/ai/debug/force-failure:
 *   post:
 *     tags: [AI Debug]
 *     summary: Verify AI failure isolation
 *     description: Forces an internal LLM error and returns the standard fallback object without a 500 response.
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Typed AI fallback response
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [status, errorEnum, analysisVersion, fallback]
 *               properties:
 *                 status: { type: string, enum: [ERROR] }
 *                 errorEnum: { type: string, example: LLM_FAILURE }
 *                 analysisVersion: { type: string, example: 1.0.0 }
 *                 fallback: { type: boolean, example: true }
 */
aiDebugRouter.post("/force-failure", async (req, res) => {
  const result = await withFailureIsolation(
    async () => { throw new Error("Forced LLM failure for isolation verification."); },
    "debug.forceFailure"
  );
  res.status(200).json(result);
});
