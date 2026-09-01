import { groq, GROQ_MODELS } from "../../lib/groq";
import { crmUpdateProposalSchema, CrmUpdateProposalExtraction } from "./validators/crmUpdateProposalSchema";

export class CrmUpdateProposalExtractionService {
  /**
   * Analyzes conversation transcripts to generate CRM update proposals.
   */
  public async extractProposals(
    transcript: string,
    currentEntitiesContext: any[]
  ): Promise<CrmUpdateProposalExtraction> {
    
    const systemPrompt = `You are an expert CRM data entry assistant.
Your task is to analyze a conversation transcript and extract potential updates to CRM fields (like budgets, lifecycle states, deal stages, etc.).

You are provided with a 'Current Entities Context' which lists the active CRM records related to this transcript (e.g. the Customer and the Deal).
Use this context to accurately map your proposed changes to the correct targetEntityId.

You MUST output a raw JSON object (without markdown wrapping) that exactly matches this schema:
{
  "proposals": [
    {
      "targetEntityType": "CUSTOMER" | "DEAL" | "CONTACT" | "COMPANY" | "TASK",
      "targetEntityId": "the ID of the entity from the context",
      "fieldChanges": { "fieldName": "newValue" },
      "riskLevel": "LOW" | "MEDIUM" | "HIGH",
      "rationale": "Why this change is suggested",
      "evidenceExtracts": ["exact quote 1", "exact quote 2"]
    }
  ]
}

Risk Guidelines:
- LOW: Minor safe updates (e.g., standardizing a title).
- MEDIUM: Significant business data (e.g., changing a budget, updating lifecycle status).
- HIGH: Destructive changes or very high impact (e.g., changing primary owner, marking a deal as Lost).

If no changes are necessary, return { "proposals": [] }.
DO NOT wrap your response in markdown \`\`\`json blocks. Return raw JSON only.`;

    const userPrompt = `
<Current_Entities_Context>
${JSON.stringify(currentEntitiesContext, null, 2)}
</Current_Entities_Context>

<Transcript>
${transcript}
</Transcript>
`;

    try {
      const response = await groq.chat.completions.create({
        model: GROQ_MODELS.FAST,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        temperature: 0.1, // Low temperature for consistent JSON
        response_format: { type: "json_object" }
      });

      const resultText = response.choices[0]?.message?.content;
      if (!resultText) {
        throw new Error("No response from Groq.");
      }

      // Parse and validate using Zod
      const parsed = JSON.parse(resultText);
      const validated = crmUpdateProposalSchema.parse(parsed);

      return validated;
    } catch (error) {
      console.error("Error in CrmUpdateProposalExtractionService:", error);
      throw error;
    }
  }
}
