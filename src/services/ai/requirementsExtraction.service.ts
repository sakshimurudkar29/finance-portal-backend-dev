import { groq, GROQ_MODELS } from "../../lib/groq";
import { requirementSchema, RequirementExtraction } from "./validators/leadIntelligenceSchemas";
import { z } from "zod";

export class RequirementsExtractionService {
  public async extractRequirements(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"
  ): Promise<RequirementExtraction[]> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to pull out specific product or service requirements mentioned in a sales communication transcript, and classify their status.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) containing a "requirements" array that exactly matches this schema:
{
  "requirements": [
    {
      "requirement": "a specific product or service requirement mentioned in the text",
      "status": "one of: MENTIONED, CONFIRMED, BLOCKER",
      "evidence": "a direct quote or summary of the evidence from the text",
      "confidence": "number between 0.0 and 1.0 representing your confidence in this extraction"
    }
  ]
}

Use "MENTIONED" for requirements casually raised, "CONFIRMED" for requirements the customer explicitly confirmed as needed, and "BLOCKER" for requirements described as a dealbreaker or hard blocker.

If no requirements are mentioned, return an empty array: { "requirements": [] }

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

      if (typeof parsedJson === "object" && parsedJson !== null && Array.isArray(parsedJson.requirements)) {
        parsedJson = parsedJson.requirements;
      } else {
        throw new Error("Expected an object containing a 'requirements' array.");
      }

      const arraySchema = z.array(requirementSchema);
      return arraySchema.parse(parsedJson);
    } catch (error) {
      console.error("Failed to parse or validate Requirements Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Requirements Extraction.");
    }
  }
}

export const requirementsExtractionService = new RequirementsExtractionService();