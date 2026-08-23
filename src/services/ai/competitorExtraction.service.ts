import { groq, GROQ_MODELS } from "../../lib/groq";
import { competitorSchema, CompetitorExtraction } from "./validators/leadIntelligenceSchemas";

export class CompetitorExtractionService {
  public async extractCompetitors(
    sourceText: string,
    sourceType: string
  ): Promise<CompetitorExtraction[] | null> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and identify any competitor mentions.
The communication type is: ${sourceType}.

You MUST output a raw JSON object with a single "competitors" array matching this structure:
{
  "competitors": [
    {
      "name": "Competitor name",
      "impact": "POSITIVE", "NEUTRAL", "NEGATIVE", or "BLOCKING",
      "context": "Context of how the competitor was mentioned",
      "confidence": "Number between 0.0 and 1.0"
    }
  ]
}

IMPORTANT RULES:
1. If no competitor mentions are detected, return {"competitors": []}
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
      
      if (!parsedJson.competitors || parsedJson.competitors.length === 0) {
        return null;
      }

      // Validate each competitor against our Zod schema
      const validatedData = parsedJson.competitors.map((comp: any) => competitorSchema.parse(comp));
      
      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Competitor Extraction JSON:", error);
      return null;
    }
  }
}

export const competitorExtractionService = new CompetitorExtractionService();
