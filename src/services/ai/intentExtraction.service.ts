import { groq, GROQ_MODELS } from "../../lib/groq";
import { intentSchema, IntentExtraction } from "./validators/leadIntelligenceSchemas";

export class IntentExtractionService {
  /**
   * Analyzes communication transcripts (email, call, whatsapp, etc.) to extract intent.
   * Uses Groq to parse the raw text and bind it to our strict intentSchema.
   */
  public async extractIntent(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"
  ): Promise<IntentExtraction> {
    
    // We inject the schema requirements into the system prompt to guide the LLM
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and extract the buying intent.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) that exactly matches this schema:
{
  "score": "number between 0.0 and 1.0 representing intent",
  "level": "one of: LOW, MEDIUM, HIGH, VERY_HIGH",
  "signals": ["list of string buying signals"],
  "evidence": "a direct quote or summary of the evidence from the text",
  "confidence": "number between 0.0 and 1.0 representing your confidence in this extraction"
}

Ensure your response is ONLY valid JSON. Do not include \`\`\`json or any other text.`;

    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Here is the transcript to analyze:\n\n"${sourceText}"` }
      ],
      temperature: 0.1, // Low temperature for consistent JSON
      response_format: { type: "json_object" }, // Force JSON mode
    });

    const rawResponse = response.choices[0]?.message?.content;
    
    if (!rawResponse) {
      throw new Error("Failed to get a response from Groq.");
    }

    try {
      // Parse the JSON string
      const parsedJson = JSON.parse(rawResponse);
      
      // Validate against our Zod schema to ensure strict type safety
      const validatedData = intentSchema.parse(parsedJson);
      
      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Intent Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Intent Extraction.");
    }
  }
}

export const intentExtractionService = new IntentExtractionService();
