import { groq, GROQ_MODELS } from "../../lib/groq";
import { nbaSchema, NBAExtraction } from "./validators/leadIntelligenceSchemas";

export class NbaGenerationService {
  /**
   * Analyzes context (communication transcript, current lead state, or both)
   * and recommends exactly ONE concrete Next Best Action to take with the lead.
   */
  public async generateNextBestAction(
    sourceText: string,
    sourceType: "EMAIL" | "WHATSAPP" | "CALL" | "MEETING"
  ): Promise<NBAExtraction> {
    const systemPrompt = `You are an expert sales intelligence AI.
Your task is to analyze a sales communication transcript and recommend exactly ONE concrete Next Best Action (NBA) for the sales rep to take with this lead.
The communication type is: ${sourceType}.

You MUST output a raw JSON object (without markdown wrapping) that exactly matches this schema:
{
  "nextBestAction": {
    "actionType": "a short category label for the action, e.g. 'call', 'email', 'send_proposal', 'schedule_demo'",
    "specificMessage": "a single, concrete, actionable next step, e.g. 'call about pricing concern'",
    "reason": "a grounded explanation citing evidence from the text for why this is the right next action",
    "confidence": "number between 0.0 and 1.0 representing your confidence in this recommendation"
  }
}

Recommend exactly ONE action — the single highest-priority next step, not a list.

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
      if (typeof parsedJson === "object" && parsedJson !== null && typeof parsedJson.nextBestAction === "object") {
        parsedJson = parsedJson.nextBestAction;
      } else {
        throw new Error("Expected an object containing a 'nextBestAction' object.");
      }
      return nbaSchema.parse(parsedJson);
    } catch (error) {
      console.error("Failed to parse or validate NBA Generation JSON:", String(error));
      console.error("Raw Output:", String(rawResponse));
      throw new Error("Invalid output format from LLM for NBA Generation.");
    }
  }
}

export const nbaGenerationService = new NbaGenerationService();