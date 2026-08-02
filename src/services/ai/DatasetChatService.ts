import { prisma } from "../../lib/prisma";
import { getActiveProvider } from "../aiProviderService";

export async function chatWithDataset(datasetId: string, userId: string, message: string, conversationId?: string) {
  const provider = getActiveProvider();
  
  const dataset = await prisma.uploadedDataset.findUnique({
    where: { id: datasetId },
    include: {
      columns: true,
      analyses: true,
      charts: true,
    }
  });

  if (!dataset) {
    throw new Error("Dataset not found");
  }

  let conversation;
  let chatHistory: any[] = [];

  if (conversationId) {
    conversation = await prisma.datasetConversation.findUnique({
      where: { id: conversationId }
    });
    if (conversation && conversation.userId === userId) {
      chatHistory = conversation.messages as any[];
    }
  }

  const schemaStr = dataset.columns.map(c => `${c.name} (${c.type})`).join(", ");
  const insightsStr = dataset.analyses.slice(0, 5).map(a => `${a.type}: ${a.title} - ${a.description}`).join("\n");

  const prompt = `
You are a world-class AI Business Intelligence Engine and Data Analyst.
You are helping a user analyze a dataset they uploaded named "${dataset.filename}".
The dataset has ${dataset.rowCount || 'unknown'} rows.

Here is the schema of the dataset:
${schemaStr}

Here are some AI-generated insights about this dataset:
${insightsStr}

Answer the user's question about the dataset concisely and professionally. Focus strictly on analyzing and interpreting the business data. Do not use Markdown formatting for lists unless necessary. Keep it conversational but analytical.`;

  const messages = [
    ...chatHistory,
    { role: "user", content: message }
  ];

  const aiResponse = await provider.chat(messages, prompt);
  
  const assistantMsg = { role: "assistant", content: aiResponse.trim() };
  messages.push(assistantMsg);

  if (conversation) {
    await prisma.datasetConversation.update({
      where: { id: conversation.id },
      data: { messages: messages }
    });
  } else {
    conversation = await prisma.datasetConversation.create({
      data: {
        datasetId,
        userId,
        messages: messages
      }
    });
  }

  return {
    conversationId: conversation.id,
    message: assistantMsg
  };
}
