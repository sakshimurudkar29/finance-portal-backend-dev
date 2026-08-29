import { conversationExtractionService } from "../../../src/services/ai/conversationExtraction.service";
import { groq, GROQ_MODELS } from "../../../src/lib/groq";

// Mock the Groq client
jest.mock("../../../src/lib/groq", () => ({
  groq: {
    chat: {
      completions: {
        create: jest.fn(),
      },
    },
  },
  GROQ_MODELS: {
    REASONING: "mock-model",
  },
}));

describe("ConversationExtractionService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should successfully extract structured data from a transcript", async () => {
    const mockTranscript = "Alice: We need to finish the integration by Friday.\nBob: I will handle the backend API.\nAlice: Great, I'll update the frontend to match. Also, let's keep the budget under $5k.";
    const mockApiResponse = {
      keyPoints: [
        {
          point: "Integration needs to be finished by Friday",
          evidence: "We need to finish the integration by Friday.",
          confidence: 0.95,
        },
        {
          point: "Budget should be kept under $5k",
          evidence: "let's keep the budget under $5k.",
          confidence: 0.9,
        }
      ],
      actionItems: [
        {
          task: "Handle the backend API",
          assignee: "Bob",
          evidence: "I will handle the backend API.",
          confidence: 0.98,
        },
        {
          task: "Update the frontend to match",
          assignee: "Alice",
          evidence: "I'll update the frontend to match.",
          confidence: 0.98,
        }
      ],
      decisions: [
        {
          decision: "Integration deadline is Friday",
          evidence: "We need to finish the integration by Friday.",
          confidence: 0.9,
        }
      ]
    };

    (groq.chat.completions.create as jest.Mock).mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify(mockApiResponse),
          },
        },
      ],
    });

    const result = await conversationExtractionService.extractFromTranscript(mockTranscript, "event-123");

    expect(groq.chat.completions.create).toHaveBeenCalledTimes(1);
    expect(groq.chat.completions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "mock-model",
        messages: expect.arrayContaining([
          expect.objectContaining({ role: "system" }),
          expect.objectContaining({
            role: "user",
            content: expect.stringContaining(mockTranscript),
          }),
        ]),
        response_format: { type: "json_object" },
      })
    );

    expect(result).toEqual(mockApiResponse);
  });

  it("should throw an error if LLM returns invalid JSON schema", async () => {
    const mockTranscript = "Hello world";
    
    // Missing required fields from the schema
    const invalidApiResponse = {
      keyPoints: [
        {
          point: "Invalid point without evidence and confidence",
        }
      ]
    };

    (groq.chat.completions.create as jest.Mock).mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify(invalidApiResponse),
          },
        },
      ],
    });

    await expect(
      conversationExtractionService.extractFromTranscript(mockTranscript)
    ).rejects.toThrow("Invalid output format from LLM for Conversation Extraction.");
  });

  it("should throw an error if LLM returns empty content", async () => {
    (groq.chat.completions.create as jest.Mock).mockResolvedValue({
      choices: [
        {
          message: {
            content: null,
          },
        },
      ],
    });

    await expect(
      conversationExtractionService.extractFromTranscript("Test")
    ).rejects.toThrow("Failed to get a response from Groq.");
  });
});
