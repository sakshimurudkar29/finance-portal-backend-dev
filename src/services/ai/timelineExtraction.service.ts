import { groq, GROQ_MODELS } from "../../lib/groq";
import { timelineSchema, TimelineExtraction } from "./validators/leadIntelligenceSchemas";

export class TimelineExtractionService {
  /**
   * Analyzes communication transcripts (email, call, whatsapp, etc.) to extract
   * the purchase/decision timeline. Uses Groq to parse the raw text and bind
   * it to our strict timelineSchema.
   * Normalizes explicit dates to ISO format and implied timelines to relative periods.
   */
  public async extractTimeline(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING" | "OTHER"
  ): Promise<TimelineExtraction | null> {
    
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and extract the purchase or decision timeline.
The communication type is: ${sourceType}.

You MUST output a single raw JSON object (without markdown wrapping) matching this schema exactly. If no timeline is detected, return an empty object: {}.

Schema structure:
{
  "isoDate": "Explicit ISO date string (e.g. '2024-12-31T00:00:00Z') if a specific date is mentioned. Omit if not applicable.",
  "relativePeriod": "Quarter (e.g., 'Q3 2024') or relative period (e.g., 'Next 3 months') when implied. Omit if not applicable.",
  "evidence": "A direct, verbatim quote from the source text that proves the timeline.",
  "confidence": "A number between 0.0 and 1.0 representing your confidence based on the clarity of the timeline mentioned."
}

Rules:
1. Normalize dates to ISO format when explicitly mentioned.
2. Normalize to a quarter or relative period when implied.
3. You must ALWAYS provide a direct quote for "evidence".
4. Evaluate "confidence" carefully. Vague statements should get lower scores (< 0.6), while clear commitments should get higher scores.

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
      const parsedJson = JSON.parse(rawResponse);
      
      // If the LLM returns an empty object (no timeline detected), return null
      if (parsedJson === null || Object.keys(parsedJson).length === 0 || (!parsedJson.isoDate && !parsedJson.relativePeriod)) {
        return null;
      }

      // Some LLMs wrap the object under a key (e.g. {"timeline": {...}}) even
      // in json_object mode — unwrap if the top-level doesn't match our shape.
      let candidate = parsedJson;
      if (
        typeof parsedJson === "object" &&
        parsedJson !== null &&
        !("evidence" in parsedJson) &&
        !("confidence" in parsedJson)
      ) {
        const keys = Object.keys(parsedJson);
        if (keys.length === 1 && typeof parsedJson[keys[0]] === "object") {
          candidate = parsedJson[keys[0]];
        }
      }

      if (candidate === null || (Object.keys(candidate).length === 0)) {
        return null;
      }

      // Validate against the timeline Zod schema
      const validatedData = timelineSchema.parse(candidate);
      
      // Post-processing: Intercept low confidence timelines
      if (validatedData.confidence < 0.6) {
        // We append a warning to the evidence as requested to mark it as LOW confidence
        validatedData.evidence = `[LOW CONFIDENCE WARNING] ${validatedData.evidence}`;
        console.warn(`Extracted timeline with low confidence (${validatedData.confidence}). Marked warning on evidence.`);
      }

      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Timeline Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Timeline Extraction.");
    }
  }
}

export const timelineExtractionService = new TimelineExtractionService();
