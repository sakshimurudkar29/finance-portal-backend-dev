import { modelRouter, RouteCompletionOptions } from "./core/modelRouter";
import { PROMPT_REGISTRY } from "./templates/promptRegistry";
import { Customer360InsightsResponse, Customer360InsightDTO } from "./validators/customer360Schemas";

export interface BuildContextPayload {
  customerId: string;
  includeTimeline?: boolean;
  includeGraph?: boolean;
}

export interface Customer360Context {
  contextId: string;
  version: string;
  latencyMs: number;
  boundedContext: {
    profile: any;
    recentTimeline: any[];
    graphRelationships: any[];
  };
}

export class Customer360ContextService {
  /**
   * Consumes canonical customer data and builds a bounded Customer360Context
   */
  public async buildCustomer360Context(payload: BuildContextPayload): Promise<Customer360Context> {
    const startTime = Date.now();
    
    // In a real implementation, this would call the canonical timeline, profile, and graph services
    // For now we mock the canonical data extraction based on the payload config.
    const mockProfile = { id: payload.customerId, name: "Acme Corp", industry: "Technology", score: 85 };
    const mockTimeline = payload.includeTimeline ? [{ id: "ev_1", type: "EMAIL", date: new Date().toISOString() }] : [];
    const mockGraph = payload.includeGraph ? [{ id: "node_1", relation: "PARENT_COMPANY", targetId: "comp_2" }] : [];

    const latencyMs = Date.now() - startTime;
    
    return {
      contextId: `ctx_${Date.now()}`,
      version: "v1.0",
      latencyMs,
      boundedContext: {
        profile: mockProfile,
        recentTimeline: mockTimeline,
        graphRelationships: mockGraph,
      }
    };
  }

  /**
   * Generates insights based on the bounded context, delegating to the AI Model Router
   */
  public async generateInsights(context: Customer360Context): Promise<Customer360InsightsResponse> {
    const templateDef = PROMPT_REGISTRY.CUSTOMER_360_INSIGHTS_TEMPLATE;
    const promptString = templateDef.template.replace(
      "{{customerContext}}",
      JSON.stringify(context.boundedContext, null, 2)
    );

    const options: RouteCompletionOptions = {
      tier: "REASONING",
      userPrompt: promptString,
      jsonFormat: true,
      promptVersion: templateDef.promptVersion,
    };

    const completionResult = await modelRouter.routeCompletion<Customer360InsightsResponse>(options);

    if (!completionResult.success || !completionResult.data) {
      throw new Error(`Failed to generate insights: ${completionResult.error}`);
    }

    // Attach metadata
    const responseData = completionResult.data;
    if (!responseData.metadata) {
      responseData.metadata = {
        promptVersion: templateDef.promptVersion,
        latencyMs: completionResult.metrics.latencyMs
      };
    } else {
      responseData.metadata.latencyMs = completionResult.metrics.latencyMs;
    }

    return responseData;
  }
}

export const customer360ContextService = new Customer360ContextService();
