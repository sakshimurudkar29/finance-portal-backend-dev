import { groq, GROQ_MODELS } from "../../lib/groq";
import { budgetSchema, BudgetExtraction } from "./validators/leadIntelligenceSchemas";

export class BudgetExtractionService {
  /**
   * Analyzes communication transcripts to extract budget information.
   * Captures explicit budget statements and infers ranges from implied signals.
   */
  public async extractBudget(
    sourceText: string,
    sourceType: string
  ): Promise<BudgetExtraction | null> {
    
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and extract any budget information present.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) matching this schema:
{
  "amount": "Explicit budget number as a float, or null if not explicitly stated",
  "currency": "Currency code like 'INR' or 'USD', default to 'INR'",
  "minRange": "Inferred or explicit minimum budget as a float, or null",
  "maxRange": "Inferred or explicit maximum budget as a float, or null",
  "evidence": "A direct quote or summary of the evidence from the text",
  "confidence": "Number between 0.0 and 1.0 representing your confidence in this extraction"
}

IMPORTANT RULES:
1. If the budget is only implied (e.g., based on company size or role), you MUST provide a range (minRange and maxRange) and set amount to null.
2. If no budget signals are detected at all, return an empty JSON object: {}
3. Ensure your response is ONLY valid JSON. Do not include \`\`\`json or any other text.`;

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
      const parsedJson = JSON.parse(rawResponse);
      
      // If the model returned an empty object or missing evidence, it means no budget was found
      if (Object.keys(parsedJson).length === 0 || !parsedJson.evidence) {
        return null;
      }

      // Validate against our Zod schema
      const validatedData = budgetSchema.parse(parsedJson);
      
      // Automatically intercept low confidence
      if (validatedData.confidence < 0.6) {
        validatedData.evidence = "[LOW CONFIDENCE WARNING] " + validatedData.evidence;
      }

      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Budget Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      return null;
    }
  }
}

export const budgetExtractionService = new BudgetExtractionService();
