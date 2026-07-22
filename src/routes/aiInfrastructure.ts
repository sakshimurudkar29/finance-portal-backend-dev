import { Router, Request, Response } from "express";
import { modelRouter, AI_MODEL_REGISTRY, ModelTier } from "../services/ai/core/modelRouter";
import { PROMPT_REGISTRY, interpolateTemplate, PromptTemplateKey } from "../services/ai/templates/promptRegistry";
import { vectorStore, VECTOR_CONFIG } from "../services/ai/memory/vectorConfig";
import asyncHandler from "../utils/asyncHandler";

export const aiInfrastructureRouter = Router();

/**
 * @route GET /ai/infrastructure/status
 * @desc Inspect real-time status of AI Model Tiers, Prompt Templates, Vector Store, and execution telemetry.
 */
aiInfrastructureRouter.get(
  "/status",
  asyncHandler(async (req: Request, res: Response) => {
    const isPgVectorEnabled = await vectorStore.checkPgVectorSupport();
    const metricsSummary = modelRouter.getRecentMetricsSummary();

    res.json({
      status: "ready",
      sprint: "Day 1 - AI Infrastructure",
      modelRegistry: AI_MODEL_REGISTRY,
      vectorStoreConfig: {
        ...VECTOR_CONFIG,
        isPgVectorEnabled,
        fallbackMode: !isPgVectorEnabled ? "In-Memory Cosine Similarity" : "PostgreSQL pgvector extension",
      },
      promptTemplatesCount: Object.keys(PROMPT_REGISTRY).length,
      registeredPromptKeys: Object.keys(PROMPT_REGISTRY),
      telemetry: metricsSummary,
    });
  })
);

/**
 * @route GET /ai/infrastructure/prompts
 * @desc List all shared system prompt definitions configured for the sprint.
 */
aiInfrastructureRouter.get(
  "/prompts",
  asyncHandler(async (_req: Request, res: Response) => {
    res.json({
      success: true,
      prompts: PROMPT_REGISTRY,
    });
  })
);

/**
 * @route POST /ai/infrastructure/test-completion
 * @desc Test an AI completion call through the Model Router to inspect raw output and telemetry in the network tab.
 */
aiInfrastructureRouter.post(
  "/test-completion",
  asyncHandler(async (req: Request, res: Response) => {
    const { tier = "REASONING", systemPrompt, userPrompt, templateKey, templateVars, jsonFormat = true } = req.body;

    let finalUserPrompt = userPrompt || "Ping test for Zyoris AI Engine status check.";
    if (templateKey && templateKey in PROMPT_REGISTRY) {
      finalUserPrompt = interpolateTemplate(templateKey as PromptTemplateKey, templateVars || {});
    }

    const startTime = Date.now();
    const result = await modelRouter.routeCompletion({
      tier: tier as ModelTier,
      systemPrompt,
      userPrompt: finalUserPrompt,
      jsonFormat: Boolean(jsonFormat),
    });

    res.json({
      success: result.success,
      data: result.data,
      rawText: result.rawText,
      error: result.error,
      aiTelemetry: {
        ...result.metrics,
        totalExecutionMs: Date.now() - startTime,
      },
    });
  })
);

/**
 * @route POST /ai/infrastructure/test-embedding
 * @desc Test vector generation, storage, and similarity search.
 */
aiInfrastructureRouter.post(
  "/test-embedding",
  asyncHandler(async (req: Request, res: Response) => {
    const { text = "Sample communication note for testing embeddings", organizationId = "demo-org", entityType = "GENERAL" } = req.body;

    const startTime = Date.now();
    const embedding = await vectorStore.generateEmbedding(text);
    const docId = await vectorStore.storeDocument({
      organizationId,
      entityType: entityType as any,
      entityId: "test-doc-id",
      content: text,
      metadata: { source: "test-embedding-endpoint" },
      embedding,
    });

    const searchResults = await vectorStore.searchSimilarDocuments(text, organizationId, { topK: 3 });

    res.json({
      success: true,
      docId,
      embeddingDimension: embedding.length,
      isPgVectorEnabled: await vectorStore.checkPgVectorSupport(),
      similarityResults: searchResults,
      aiTelemetry: {
        latencyMs: Date.now() - startTime,
        operation: "vector_embedding_and_search",
      },
    });
  })
);
