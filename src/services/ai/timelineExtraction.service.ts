import { groq, GROQ_MODELS } from "../../lib/groq";
import { timelineSchema, TimelineExtraction } from "./validators/leadIntelligenceSchemas";

export class TimelineExtractionService {
  /**
   * Analyzes communication transcripts (email, call, whatsapp, etc.) to extract
   * the purchase/decision timeline. Uses Groq to parse the raw text and bind
   * it to our strict timelineSchema.
   */
  public async extractTimeline(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"
  ): Promise<TimelineExtraction | null> {

    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and extract any purchase or decision timeline mentioned.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) that exactly matches this schema:
{
  "isoDate": "explicit ISO 8601 date if one is mentioned, otherwise omit this field",
  "relativePeriod": "a relative period like 'Next quarter' or 'end of next month', otherwise omit this field",
  "evidence": "a direct quote or summary of the evidence from the text",
  "confidence": "number between 0.0 and 1.0 representing your confidence in this extraction"
}

If no timeline or deadline is mentioned anywhere in the text, output exactly: null

Ensure your response is ONLY valid JSON (an object or the literal null). Do not include \`\`\`json or any other text.`;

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

      // No timeline detected
      if (parsedJson === null) {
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

      if (candidate === null) {
        return null;
      }

      const validatedData = timelineSchema.parse(candidate);
      return validatedData;
    } catch (error) {
      console.error("Failed to parse or validate Timeline Extraction JSON:", error);
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Timeline Extraction.");
    }
  }
}

export const timelineExtractionService = new TimelineExtractionService();