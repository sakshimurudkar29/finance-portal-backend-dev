// src/routes/ollama.ts
import { Router } from "express";
import { listModels, generate, getEmbeddings, isOllamaAvailable } from "../services/ollamaService";

export const ollamaRouter = Router();

/**
 * @openapi
 * /ollama/status:
 *   get:
 *     tags: [Ollama]
 *     summary: Check if the local Ollama instance is reachable
 *     description: >
 *       Pings the local Ollama server (default http://localhost:11434) to confirm
 *       it is running and reachable before attempting inference calls.
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Ollama availability status
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 available:
 *                   type: boolean
 */
ollamaRouter.get("/status", async (req, res, next) => {
  try {
    const available = await isOllamaAvailable();
    res.json({ available });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /ollama/models:
 *   get:
 *     tags: [Ollama]
 *     summary: List locally available Ollama models
 *     description: >
 *       Returns all models currently pulled and available on the local
 *       Ollama instance (equivalent to `ollama list`).
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of locally available models
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 models:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       name:
 *                         type: string
 *                       model:
 *                         type: string
 *                       modified_at:
 *                         type: string
 *                       size:
 *                         type: number
 *                       digest:
 *                         type: string
 */
ollamaRouter.get("/models", async (req, res, next) => {
  try {
    const models = await listModels();
    res.json({ models });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /ollama/generate:
 *   post:
 *     tags: [Ollama]
 *     summary: Raw text completion using a local Ollama model
 *     description: >
 *       Sends a single prompt (no chat history) to a local Ollama model
 *       and returns the generated text. Useful for one-off completions
 *       that don't need conversational context.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - prompt
 *             properties:
 *               prompt:
 *                 type: string
 *               model:
 *                 type: string
 *                 description: Defaults to OLLAMA_MODEL env var or "llama3.1"
 *               systemPrompt:
 *                 type: string
 *               temperature:
 *                 type: number
 *     responses:
 *       200:
 *         description: Generated text response
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 response:
 *                   type: string
 *       400:
 *         description: Missing required "prompt" field
 */
ollamaRouter.post("/generate", async (req, res, next) => {
  try {
    const { prompt, model, systemPrompt, temperature } = req.body;
    if (!prompt) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "prompt is required." });
    }
    const response = await generate({ prompt, model, systemPrompt, temperature });
    res.json({ response });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /ollama/embeddings:
 *   post:
 *     tags: [Ollama]
 *     summary: Generate vector embeddings for text using a local Ollama model
 *     description: >
 *       Returns a numeric embedding vector for the given input text, for use
 *       in search, similarity, or retrieval-augmented generation (RAG) workflows.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - input
 *             properties:
 *               input:
 *                 type: string
 *               model:
 *                 type: string
 *                 description: Defaults to OLLAMA_EMBED_MODEL env var or "llama3.1"
 *     responses:
 *       200:
 *         description: Embedding vector
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 embedding:
 *                   type: array
 *                   items:
 *                     type: number
 *       400:
 *         description: Missing required "input" field
 */
ollamaRouter.post("/embeddings", async (req, res, next) => {
  try {
    const { input, model } = req.body;
    if (!input) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "input is required." });
    }
    const embedding = await getEmbeddings({ input, model });
    res.json({ embedding });
  } catch (err) {
    next(err);
  }
});