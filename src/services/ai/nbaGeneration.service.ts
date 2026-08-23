import { groq, GROQ_MODELS } from "../../lib/groq";
import { nbaSchema, NBAExtraction } from "./validators/leadIntelligenceSchemas";

export class NBAGenerationService {
  public async generateNBA(
    sourceText: string,
    sourceType: string
  ): Promise<NBAExtraction | null> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and produce exactly ONE Next Best Action (NBA).
The communication type is: ${sourceType}.

You MUST output a raw JSON object matching this schema:
{
  "actionType": "General category of action (e.g., CALL, EMAIL, MEETING)",
  "specificMessage": "A concrete message, e.g. 'call about pricing concern'. Never generic like 'follow up'.",
  "reason": "A reason grounded in evidence from the transcript",
  "confidence": "Number between 0.0 and 1.0"
}

IMPORTANT RULES:
1. The specificMessage MUST be concrete. Generic 'follow up' is not allowed.
2. Produce exactly ONE Next Best Action.
3. If no actionable item is detected, return an empty JSON object: {}
4. Ensure your response is ONLY valid JSON.`;

    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Here is the transcript to analyze:\n\n"${sourceText}"` }
      ],
      temperature: 0.2, // slightly higher temp for generation
      response_format: { type: "json_object" },
    });

    const rawResponse = response.choices[0]?.message?.content;
    
    if (!rawResponse) {
      throw new Error("Failed to get a response from Groq.");
    }

    try {
      const parsedJson = JSON.parse(rawResponse);
      
      if (Object.keys(parsedJson).length === 0 || !parsedJson.specificMessage) {
        return null;
      }

      const validatedData = nbaSchema.parse(parsedJson);
      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate NBA Generation JSON:", error);
      return null;
    }
  }
}

export const nbaGenerationService = new NBAGenerationService();
