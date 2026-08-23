import { groq, GROQ_MODELS } from "../../lib/groq";
import { requirementSchema, RequirementExtraction } from "./validators/leadIntelligenceSchemas";

export class RequirementExtractionService {
  public async extractRequirements(
    sourceText: string,
    sourceType: string
  ): Promise<RequirementExtraction[] | null> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and extract product/service requirements.
The communication type is: ${sourceType}.

You MUST output a raw JSON object with a single "requirements" array matching this structure:
{
  "requirements": [
    {
      "requirement": "Description of the requirement",
      "status": "MENTIONED", "CONFIRMED", or "BLOCKER",
      "evidence": "Supporting evidence from the text",
      "confidence": "Number between 0.0 and 1.0"
    }
  ]
}

IMPORTANT RULES:
1. If no requirements are detected, return {"requirements": []}
2. Ensure your response is ONLY valid JSON.`;

    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Here is the transcript to analyze:\n\n"${sourceText}"` }
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    });

    const rawResponse = response.choices[0]?.message?.content;
    
    if (!rawResponse) {
      throw new Error("Failed to get a response from Groq.");
    }

    try {
      const parsedJson = JSON.parse(rawResponse);
      
      if (!parsedJson.requirements || parsedJson.requirements.length === 0) {
        return null;
      }

      const validatedData = parsedJson.requirements.map((req: any) => requirementSchema.parse(req));
      
      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Requirement Extraction JSON:", error);
      return null;
    }
  }
}

export const requirementExtractionService = new RequirementExtractionService();
