import Groq from "groq-sdk";
import { groq, GROQ_MODELS } from "../../../lib/groq";

/**
 * Model Tier Definitions for Tiered Routing
 */
export type ModelTier = "FAST" | "REASONING" | "AUDIO";

export interface ModelRouteConfig {
  tier: ModelTier;
  model: string;
  maxTokensDefault: number;
  temperatureDefault: number;
  description: string;
}

export const AI_MODEL_REGISTRY: Record<ModelTier, ModelRouteConfig> = {
  FAST: {
    tier: "FAST",
    model: GROQ_MODELS.FAST,
    maxTokensDefault: 1024,
    temperatureDefault: 0.1,
    description: "Ultra-low latency classification, entity extraction, and sentiment scoring (<200ms target)",
  },
  REASONING: {
    tier: "REASONING",
    model: GROQ_MODELS.REASONING,
    maxTokensDefault: 2048,
    temperatureDefault: 0.3,
    description: "Complex reasoning, lead scoring, executive synthesis, and multi-channel intelligence (<800ms target)",
  },
  AUDIO: {
    tier: "AUDIO",
    model: "whisper-large-v3",
    maxTokensDefault: 4096,
    temperatureDefault: 0.0,
    description: "High-accuracy real-time and post-call speech-to-text transcription",
  },
};

export interface TokenUsageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  latencyMs: number;
  modelUsed: string;
  timestamp: string;
}

export interface RouteCompletionOptions {
  tier?: ModelTier;
  systemPrompt?: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  jsonFormat?: boolean;
  retries?: number;
  promptVersion?: string;
  analysisVersion?: string;
}

export interface RouteCompletionResult<T = any> {
  success: boolean;
  data: T | null;
  rawText: string;
  metrics: TokenUsageMetrics;
  error?: string;
  modelVersion?: string;
  promptVersion?: string;
  analysisVersion?: string;
}

/**
 * Centralized AI Model Router & Gateway Service
 * Handles model routing, automatic retries with exponential backoff, JSON structure enforcement, and telemetry tracking.
 */
export class AIModelRouter {
  private static instance: AIModelRouter;
  private metricsLog: TokenUsageMetrics[] = [];

  private constructor() {}

  public static getInstance(): AIModelRouter {
    if (!AIModelRouter.instance) {
      AIModelRouter.instance = new AIModelRouter();
    }
    return AIModelRouter.instance;
  }

  /**
   * Executes a prompt completion against the selected model tier with automatic retry and JSON parsing.
   */
  public async routeCompletion<T = any>(options: RouteCompletionOptions): Promise<RouteCompletionResult<T>> {
    const tier = options.tier || "REASONING";
    const routeConfig = AI_MODEL_REGISTRY[tier];
    const model = routeConfig.model;
    const maxTokens = options.maxTokens || routeConfig.maxTokensDefault;
    const temperature = options.temperature ?? routeConfig.temperatureDefault;
    const jsonFormat = options.jsonFormat ?? true;
    const maxRetries = options.retries ?? 2;

    const messages: Groq.Chat.ChatCompletionMessageParam[] = [];
    if (options.systemPrompt) {
      messages.push({ role: "system", content: options.systemPrompt });
    }
    messages.push({ role: "user", content: options.userPrompt });

    let attempt = 0;
    const startTime = Date.now();

    while (attempt <= maxRetries) {
      try {
        const response = await groq.chat.completions.create({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          ...(jsonFormat ? { response_format: { type: "json_object" } } : {}),
        });

        const latencyMs = Date.now() - startTime;
        const choice = response.choices[0];
        const rawText = choice?.message?.content || (jsonFormat ? "{}" : "");

        const metrics: TokenUsageMetrics = {
          promptTokens: response.usage?.prompt_tokens || 0,
          completionTokens: response.usage?.completion_tokens || 0,
          totalTokens: response.usage?.total_tokens || 0,
          latencyMs,
          modelUsed: model,
          timestamp: new Date().toISOString(),
        };

        this.recordMetrics(metrics);

        let data: T | null = null;
        if (jsonFormat) {
          try {
            data = JSON.parse(rawText) as T;
          } catch (parseError: any) {
            console.warn(`[AIModelRouter] JSON parse warning on attempt ${attempt + 1}:`, parseError.message);
            if (attempt === maxRetries) {
              return {
                success: false,
                data: null,
                rawText,
                metrics,
                error: `Failed to parse structured JSON: ${parseError.message}`,
                modelVersion: model,
                promptVersion: options.promptVersion,
                analysisVersion: options.analysisVersion,
              };
            }
            attempt++;
            await this.delay(Math.pow(2, attempt) * 500);
            continue;
          }
        } else {
          data = rawText as unknown as T;
        }

        return {
          success: true,
          data,
          rawText,
          metrics,
          modelVersion: model,
          promptVersion: options.promptVersion,
          analysisVersion: options.analysisVersion,
        };
      } catch (apiError: any) {
        attempt++;
        const isRateLimitOrTimeout = apiError?.status === 429 || apiError?.status >= 500 || apiError?.code === "ETIMEDOUT";
        console.error(`[AIModelRouter] API error on attempt ${attempt}/${maxRetries + 1} (Model: ${model}):`, apiError?.message || apiError);

        if (attempt > maxRetries || !isRateLimitOrTimeout) {
          const latencyMs = Date.now() - startTime;
          const fallbackMetrics: TokenUsageMetrics = {
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            latencyMs,
            modelUsed: model,
            timestamp: new Date().toISOString(),
          };
          return {
            success: false,
            data: null,
            rawText: "",
            metrics: fallbackMetrics,
            error: apiError?.message || "Groq API completion failed after retries",
            modelVersion: model,
            promptVersion: options.promptVersion,
            analysisVersion: options.analysisVersion,
          };
        }

        // Exponential backoff
        await this.delay(Math.pow(2, attempt) * 500);
      }
    }

    return {
      success: false,
      data: null,
      rawText: "",
      metrics: {
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: Date.now() - startTime,
        modelUsed: routeConfig.model,
        timestamp: new Date().toISOString(),
      },
      error: "Max retries exceeded without successful response",
      modelVersion: routeConfig.model,
      promptVersion: options.promptVersion,
      analysisVersion: options.analysisVersion,
    };
  }

  /**
   * Records execution telemetry
   */
  private recordMetrics(metrics: TokenUsageMetrics): void {
    this.metricsLog.push(metrics);
    if (this.metricsLog.length > 500) {
      this.metricsLog.shift();
    }
    console.info(`[AIModelRouter Telemetry] Model: ${metrics.modelUsed} | Latency: ${metrics.latencyMs}ms | Tokens: ${metrics.totalTokens} (Prompt: ${metrics.promptTokens}, Comp: ${metrics.completionTokens})`);
  }

  /**
   * Returns summary of recent execution metrics
   */
  public getRecentMetricsSummary() {
    const totalCalls = this.metricsLog.length;
    const totalTokens = this.metricsLog.reduce((sum, m) => sum + m.totalTokens, 0);
    const avgLatency = totalCalls > 0 
      ? Math.round(this.metricsLog.reduce((sum, m) => sum + m.latencyMs, 0) / totalCalls) 
      : 0;

    return {
      totalCalls,
      totalTokens,
      avgLatencyMs: avgLatency,
      recentLogs: this.metricsLog.slice(-10),
    };
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export const modelRouter = AIModelRouter.getInstance();
