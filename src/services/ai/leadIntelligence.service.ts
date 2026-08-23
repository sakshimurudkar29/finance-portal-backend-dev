import { riskExtractionService } from "./riskExtraction.service";
import { timelineExtractionService } from "./timelineExtraction.service";
import { decisionMakerExtractionService } from "./decisionMakerExtraction.service";
import { competitorExtractionService } from "./competitorExtraction.service";
import { requirementExtractionService } from "./requirementExtraction.service";
import { nbaGenerationService } from "./nbaGeneration.service";
import { logger } from "../../lib/logger";

export type AiFailureObject = {
  status: "ERROR";
  errorEnum: string;
  analysisVersion: string;
  fallback: true;
  message?: string;
};

export const withFailureIsolation = async <T>(
  operation: () => Promise<T>,
  context: string
): Promise<T | AiFailureObject> => {
  try {
    return await operation();
  } catch (error: any) {
    logger.error({ err: error, context }, `AI Extraction failed: ${context}`);
    return {
      status: "ERROR",
      errorEnum: "LLM_FAILURE",
      analysisVersion: "1.0.0",
      fallback: true,
      message: error?.message || "Unknown error occurred during AI extraction",
    };
  }
};

export const leadIntelligenceService = {
  async extractRisks(sourceText: string, sourceType: string) {
    return withFailureIsolation(
      () => riskExtractionService.extractRisks(sourceText, sourceType),
      "riskExtraction"
    );
  },
  
  async extractTimeline(sourceText: string, sourceType: string) {
    return withFailureIsolation(
      () => timelineExtractionService.extractTimeline(sourceText, sourceType),
      "timelineExtraction"
    );
  },

  async extractDecisionMaker(sourceText: string, sourceType: string) {
    return withFailureIsolation(
      () => decisionMakerExtractionService.extractDecisionMaker(sourceText, sourceType),
      "decisionMakerExtraction"
    );
  },

  async extractCompetitors(sourceText: string, sourceType: string) {
    return withFailureIsolation(
      () => competitorExtractionService.extractCompetitors(sourceText, sourceType),
      "competitorExtraction"
    );
  },

  async extractRequirements(sourceText: string, sourceType: string) {
    return withFailureIsolation(
      () => requirementExtractionService.extractRequirements(sourceText, sourceType),
      "requirementExtraction"
    );
  },

  async generateNBA(sourceText: string, sourceType: string) {
    return withFailureIsolation(
      () => nbaGenerationService.generateNBA(sourceText, sourceType),
      "nbaGeneration"
    );
  }
};
