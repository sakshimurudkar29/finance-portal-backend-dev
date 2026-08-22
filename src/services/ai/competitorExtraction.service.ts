import { groq, GROQ_MODELS } from "../../lib/groq";
import { competitorSchema, CompetitorExtraction } from "./validators/leadIntelligenceSchemas";
import { z } from "zod";

export class CompetitorExtractionService {
  public async extractCompetitors(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"
  ): Promise<CompetitorExtraction[]> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to identify mentions of competitors in a sales communication transcript and classify their impact on the deal.
The communication type is: ${sourceType}.

You MUST output a raw JSON array (without markdown wrapping) containing objects that exactly match this schema:
[
  {
    "name": "the competitor's name as mentioned in the text",
    "impact": "one of: POSITIVE, NEUTRAL, NEGATIVE, BLOCKING",
    "context": "a direct quote or summary of how the competitor was mentioned",
    "confidence": "number between 0.0 and 1.0 representing your confidence in this extraction"
  }
]

If no competitors are mentioned, return an empty array: []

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

      if (typeof parsedJson === "object" && parsedJson !== null && !Array.isArray(parsedJson)) {
        const keys = Object.keys(parsedJson);
        if (keys.length === 1 && Array.isArray(parsedJson[keys[0]])) {
          // Wrapped like {"competitors": [...]}
          parsedJson = parsedJson[keys[0]];
        } else if ("name" in parsedJson && "impact" in parsedJson) {
          // A single bare competitor object — wrap it into an array
          parsedJson = [parsedJson];
        } else {
          throw new Error("Expected an array but received an unrecognized object shape.");
        }
      }

      const arraySchema = z.array(competitorSchema);
      return arraySchema.parse(parsedJson);
    } catch (error) {
      console.error("Failed to parse or validate Competitor Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Competitor Extraction.");
    }
  }
}

export const competitorExtractionService = new CompetitorExtractionService();