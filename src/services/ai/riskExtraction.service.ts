import { groq, GROQ_MODELS } from "../../lib/groq";
import { riskSchema, RiskExtraction } from "./validators/leadIntelligenceSchemas";
import { z } from "zod";

export class RiskExtractionService {
  /**
   * Analyzes communication transcripts (email, call, whatsapp, etc.) to extract risks.
   * Uses Groq to parse the raw text and bind it to our strict riskSchema array.
   */
  public async extractRisks(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING" | "OTHER"
  ): Promise<RiskExtraction[]> {
    
    // We inject the schema requirements into the system prompt to guide the LLM
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and extract any business risks present.
The communication type is: ${sourceType}.

You MUST output a raw JSON array (without markdown wrapping) containing objects that exactly match this schema:
[
  {
    "type": "one of: BUDGET_CONCERN, TIMELINE_RISK, COMPETITOR_THREAT, INACTIVITY, OTHER",
    "severity": "one of: LOW, MEDIUM, HIGH, CRITICAL",
    "evidence": "a direct quote or summary of the evidence from the text",
    "confidence": "number between 0.0 and 1.0 representing your confidence in this extraction"
  }
]

If no risks are detected, return an empty array: []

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
      let parsedJson = JSON.parse(rawResponse);
      
      // Some LLMs might wrap the array in an object when json_object mode is on (e.g., {"risks": []})
      if (typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
        const keys = Object.keys(parsedJson);
        if (keys.length === 1 && Array.isArray(parsedJson[keys[0]])) {
           parsedJson = parsedJson[keys[0]];
        } else {
           // Fallback in case it returns an object instead of array directly
           throw new Error("Expected an array but received an object.");
        }
      }

      // Validate against our Zod schema to ensure strict type safety
      const arraySchema = z.array(riskSchema);
      const validatedData = arraySchema.parse(parsedJson);
      
      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Risk Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      // Return empty array on failure, or could re-throw depending on exact requirements
      throw new Error("Invalid output format from LLM for Risk Extraction.");
    }
  }
}

export const riskExtractionService = new RiskExtractionService();
