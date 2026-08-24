import { riskExtractionService } from "./riskExtraction.service";
import { timelineExtractionService } from "./timelineExtraction.service";
import { decisionMakerExtractionService } from "./decisionMakerExtraction.service";
import { competitorExtractionService } from "./competitorExtraction.service";
import { requirementExtractionService } from "./requirementExtraction.service";
import { nbaGenerationService } from "./nbaGeneration.service";
<<<<<<< HEAD
import { intentExtractionService } from "./intentExtraction.service";
=======
>>>>>>> ba2fe54 (add Integration domain schema foundation)
import { logger } from "../../shared/logger";

export type AiFailureObject = {
  status: "ERROR";
  errorEnum: string;
  analysisVersion: string;
  fallback: true;
  message?: string;
};

// Define standard sourceType to match extraction services
type SourceType = "EMAIL" | "WHATSAPP" | "CALL" | "MEETING" | "OTHER";
type StrictSourceType = "EMAIL" | "WHATSAPP" | "CALL" | "MEETING";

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
<<<<<<< HEAD
  async extractIntent(sourceText: string, sourceType: StrictSourceType) {
    return withFailureIsolation(
      () => intentExtractionService.extractIntent(sourceText, sourceType),
      "intentExtraction"
    );
  },
=======
>>>>>>> ba2fe54 (add Integration domain schema foundation)
  async extractRisks(sourceText: string, sourceType: SourceType) {
    return withFailureIsolation(
      () => riskExtractionService.extractRisks(sourceText, sourceType),
      "riskExtraction"
    );
  },
  
  async extractTimeline(sourceText: string, sourceType: SourceType) {
    return withFailureIsolation(
      () => timelineExtractionService.extractTimeline(sourceText, sourceType),
      "timelineExtraction"
    );
  },

  async extractDecisionMaker(sourceText: string, sourceType: StrictSourceType) {
    return withFailureIsolation(
      () => decisionMakerExtractionService.extractDecisionMaker(sourceText, sourceType),
      "decisionMakerExtraction"
    );
  },

  async extractCompetitors(sourceText: string, sourceType: StrictSourceType) {
    return withFailureIsolation(
      () => competitorExtractionService.extractCompetitors(sourceText, sourceType),
      "competitorExtraction"
    );
  },

  async extractRequirements(sourceText: string, sourceType: StrictSourceType) {
    return withFailureIsolation(
      // The dev branch might have requirementsExtractionService or requirementExtractionService
      // Let's stick with the imported one.
      () => requirementExtractionService.extractRequirements(sourceText, sourceType as "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"),
      "requirementExtraction"
    );
  },

  async generateNBA(sourceText: string, sourceType: StrictSourceType) {
    return withFailureIsolation(
      () => nbaGenerationService.generateNextBestAction(sourceText, sourceType),
      "nbaGeneration"
    );
  }
};
