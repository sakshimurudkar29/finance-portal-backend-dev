import { z } from "zod";

export const conversationExtractionSchema = z.object({
  keyPoints: z.array(z.object({
    point: z.string().describe("A key point discussed in the conversation"),
    evidence: z.string().describe("Direct quote or summary of the evidence from the transcript"),
    confidence: z.number().min(0).max(1).describe("Confidence score between 0.0 and 1.0"),
  })).describe("Key points discussed in the conversation"),
  actionItems: z.array(z.object({
    task: z.string().describe("The action item or task to be done"),
    assignee: z.string().optional().describe("Person assigned to the task, if mentioned"),
    evidence: z.string().describe("Direct quote or summary of the evidence from the transcript"),
    confidence: z.number().min(0).max(1).describe("Confidence score between 0.0 and 1.0"),
  })).describe("Action items extracted from the conversation"),
  decisions: z.array(z.object({
    decision: z.string().describe("A decision made during the conversation"),
    evidence: z.string().describe("Direct quote or summary of the evidence from the transcript"),
    confidence: z.number().min(0).max(1).describe("Confidence score between 0.0 and 1.0"),
  })).describe("Decisions made during the conversation"),
});

export type ConversationExtraction = z.infer<typeof conversationExtractionSchema>;
