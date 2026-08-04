import { prisma } from "../../lib/prisma";
import { modelRouter } from "./core/modelRouter";

export async function chatWithDataset(sessionId: string, userId: string, message: string, chatSessionId?: string) {
  const session = await prisma.analysisSession.findUnique({
    where: { id: sessionId },
    include: {
      dataset: { include: { columns: true } },
      insights: true,
      charts: true,
    }
  });

  if (!session || !session.dataset) {
    throw new Error("Analysis session or dataset not found");
  }

  let chatSession;
  let chatHistory: any[] = [];

  if (chatSessionId) {
    chatSession = await prisma.datasetChatSession.findUnique({
      where: { id: chatSessionId },
      include: { messages: { orderBy: { createdAt: 'asc' } } }
    });
    if (chatSession && chatSession.userId === userId) {
      chatHistory = chatSession.messages.map(m => ({ role: m.role, content: m.content }));
    }
  }

  const schemaStr = session.dataset.columns.map(c => `${c.name} (${c.type})`).join(", ");
  const insightsStr = session.insights.slice(0, 10).map(a => `${a.type}: ${a.title} - ${a.description}`).join("\n");

  const prompt = `
You are a world-class AI Business Intelligence Engine and Data Analyst.
You are helping a user analyze a dataset they uploaded named "${session.filename}".
The dataset has ${session.dataset.rowCount} rows.

Here is the schema of the dataset:
${schemaStr}

Here are some AI-generated insights about this dataset:
${insightsStr}

Answer the user's question about the dataset concisely and professionally. Focus strictly on analyzing and interpreting the business data. Provide factual responses based on the provided schema and insights. Keep it conversational but highly analytical.`;

  const messages = [
    ...chatHistory,
    { role: "user", content: message }
  ];

  const result = await modelRouter.routeCompletion<any>({
    tier: "REASONING",
    systemPrompt: prompt,
    userPrompt: message,
    jsonFormat: false
  });

  const aiResponse = result.rawText.trim();

  // Create chat session if doesn't exist
  if (!chatSession) {
    chatSession = await prisma.datasetChatSession.create({
      data: {
        sessionId,
        userId,
      }
    });
  }

  // Save user message
  await prisma.datasetChatMessage.create({
    data: {
      chatSessionId: chatSession.id,
      role: "user",
      content: message
    }
  });

  // Save assistant message
  const assistantMessageRecord = await prisma.datasetChatMessage.create({
    data: {
      chatSessionId: chatSession.id,
      role: "assistant",
      content: aiResponse
    }
  });

  return {
    conversationId: chatSession.id,
    message: { role: "assistant", content: aiResponse, id: assistantMessageRecord.id }
  };
}
