import { modelRouter, RouteCompletionOptions } from "../core/modelRouter";
import { PROMPT_REGISTRY } from "../templates/promptRegistry";
import { MeetingPrepResponse } from "./validators/meetingPrepSchemas";
import { logger } from "../../shared/logger";

export interface MeetingMetadata {
  date?: string;
  participants?: string[];
  purpose?: string;
  duration?: number;
}

export class MeetingPrepGenerationService {
  /**
   * Generates meeting preparation insights based on Customer360Context.
   */
  public async generateMeetingPrep(
    customerContext: any,
    meetingMetadata: MeetingMetadata
  ): Promise<MeetingPrepResponse> {
    const startTime = Date.now();
    const templateDef = PROMPT_REGISTRY.MEETING_PREP_GENERATION_TEMPLATE;
    
    let promptString = templateDef.template
      .replace("{{customerContext}}", JSON.stringify(customerContext, null, 2))
      .replace("{{meetingMetadata}}", JSON.stringify(meetingMetadata, null, 2));

    const options: RouteCompletionOptions = {
      tier: "REASONING",
      userPrompt: promptString,
      jsonFormat: true,
      promptVersion: templateDef.promptVersion,
    };

    try {
      const completionResult = await modelRouter.routeCompletion<MeetingPrepResponse>(options);

      if (!completionResult.success || !completionResult.data) {
        throw new Error(`Failed to generate meeting prep: ${completionResult.error}`);
      }

      const responseData = completionResult.data;
      responseData.metadata = {
        promptVersion: templateDef.promptVersion,
        latencyMs: completionResult.metrics.latencyMs,
        missingDataMarked: true
      };

      return responseData;
    } catch (error: any) {
      logger.error({ err: error }, "Failed in meetingPrepGenerationService");
      throw error;
    }
  }
}

export const meetingPrepGenerationService = new MeetingPrepGenerationService();
