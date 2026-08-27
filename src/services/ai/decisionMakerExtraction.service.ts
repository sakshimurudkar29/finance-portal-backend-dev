import { groq, GROQ_MODELS } from "../../lib/groq";
import { decisionMakerSchema, DecisionMakerExtraction } from "./validators/leadIntelligenceSchemas";

export class DecisionMakerExtractionService {
  public async extractDecisionMaker(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"
  ): Promise<DecisionMakerExtraction> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to classify a participant's purchasing authority based on their job title and the conversational context.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) that exactly matches this schema:
{
  "decisionMaker": {
    "authority": "one of: INFLUENCER, DECISION_MAKER, BUDGET_HOLDER, UNKNOWN",
    "evidence": "a direct quote or summary of the evidence from the text",
    "confidence": "number between 0.0 and 1.0 representing your confidence in this extraction"
  }
}

If no participant authority can be determined, use "UNKNOWN" for authority.

Ensure your response is ONLY valid JSON. Do not include \`\`\`json or any other text.`;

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
      let parsedJson = JSON.parse(rawResponse);
      if (typeof parsedJson === "object" && parsedJson !== null && typeof parsedJson.decisionMaker === "object") {
        parsedJson = parsedJson.decisionMaker;
      } else {
        throw new Error("Expected an object containing a 'decisionMaker' object.");
      }
      return decisionMakerSchema.parse(parsedJson);
    } catch (error) {
      console.error("Failed to parse or validate Decision Maker Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Decision Maker Extraction.");
    }
  }
}

export const decisionMakerExtractionService = new DecisionMakerExtractionService();