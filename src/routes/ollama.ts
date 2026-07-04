// src/routes/ollama.ts
import { Router } from "express";
import { listModels, generate, getEmbeddings, isOllamaAvailable } from "../services/ollamaService";

export const ollamaRouter = Router();

// GET /ollama/status — check if Ollama is reachable
ollamaRouter.get("/status", async (req, res, next) => {
  try {
    const available = await isOllamaAvailable();
    res.json({ available });
  } catch (err) {
    next(err);
  }
});

// GET /ollama/models — list locally available models
ollamaRouter.get("/models", async (req, res, next) => {
  try {
    const models = await listModels();
    res.json({ models });
  } catch (err) {
    next(err);
  }
});

// POST /ollama/generate — raw text completion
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

// POST /ollama/embeddings — get vector embeddings for text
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