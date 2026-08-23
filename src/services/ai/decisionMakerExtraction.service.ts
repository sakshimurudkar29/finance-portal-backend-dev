import { groq, GROQ_MODELS } from "../../lib/groq";
import { decisionMakerSchema, DecisionMakerExtraction } from "./validators/leadIntelligenceSchemas";

export class DecisionMakerExtractionService {
  public async extractDecisionMaker(
    sourceText: string,
    sourceType: string
  ): Promise<DecisionMakerExtraction | null> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and classify a participant's authority.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) matching this schema:
{
  "authority": "INFLUENCER", "DECISION_MAKER", "BUDGET_HOLDER", or "UNKNOWN",
  "evidence": "A direct quote or summary of the evidence from the text",
  "confidence": "Number between 0.0 and 1.0 representing your confidence"
}

IMPORTANT RULES:
1. Decision Maker can't be asserted below 0.65 confidence. If your confidence is lower, fallback to INFLUENCER or UNKNOWN.
2. If no signals are detected, return an empty JSON object: {}
3. Ensure your response is ONLY valid JSON.`;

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
      
      if (Object.keys(parsedJson).length === 0 || !parsedJson.evidence) {
        return null;
      }

      const validatedData = decisionMakerSchema.parse(parsedJson);
      
      if (validatedData.authority === "DECISION_MAKER" && validatedData.confidence < 0.65) {
          validatedData.authority = "INFLUENCER";
      }

      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Decision Maker JSON:", error);
      return null;
    }
  }
}

export const decisionMakerExtractionService = new DecisionMakerExtractionService();
