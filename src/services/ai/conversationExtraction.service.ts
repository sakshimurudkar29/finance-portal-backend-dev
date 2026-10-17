import { groq, GROQ_MODELS } from "../../lib/groq";
import { conversationExtractionSchema, ConversationExtraction } from "./validators/conversationExtractionSchemas";

export class ConversationExtractionService {
  /**
   * Analyzes conversation transcripts to extract key points, action items, and decisions.
   * Uses Groq to parse the raw text and bind it to our strict conversationExtractionSchema.
   */
  public async extractFromTranscript(
    transcript: string,
    sourceEventId?: string
  ): Promise<ConversationExtraction> {
    
    const systemPrompt = `You are an expert meeting assistant AI.
Your task is to analyze a conversation transcript and extract structured information including key points, action items, and decisions.

You MUST output a raw JSON object (without markdown wrapping) that exactly matches this schema:
{
  "keyPoints": [
    {
      "point": "description of key point",
      "evidence": "direct quote or summary of evidence",
      "confidence": number between 0.0 and 1.0
    }
  ],
  "actionItems": [
    {
      "task": "description of task",
      "assignee": "name of assignee if mentioned, else omit or empty",
      "evidence": "direct quote or summary of evidence",
      "confidence": number between 0.0 and 1.0
    }
  ],
  "decisions": [
    {
      "decision": "description of decision",
      "evidence": "direct quote or summary of evidence",
      "confidence": number between 0.0 and 1.0
    }
  ]
}

If any category has no items, return an empty array for that category.
Ensure your response is ONLY valid JSON. Do not include \`\`\`json or any other text.`;

    const response = await groq.chat.completions.create({
      model: GROQ_MODELS.REASONING,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: `Here is the transcript to analyze:\n\n"${transcript}"` }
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
      const validatedData = conversationExtractionSchema.parse(parsedJson);
      
      return validatedData;
    } catch (error: any) {
      console.error("Failed to parse or validate Conversation Extraction JSON:", error instanceof Error ? error.message : String(error));
      console.error("Raw Output:", rawResponse);
      throw new Error("Invalid output format from LLM for Conversation Extraction.");
    }
  }
}

export const conversationExtractionService = new ConversationExtractionService();
