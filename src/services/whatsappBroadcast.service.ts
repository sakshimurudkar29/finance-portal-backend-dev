import axios from "axios";
import { prisma } from "../lib/prisma";
import { activityCaptureService } from "./activityCapture/activityCapture.service";
import { logger } from "../shared/logger";
// Temporarily disabled recent WhatsApp integration service import:
// import { metaWhatsAppService } from "./whatsapp/metaWhatsApp.service";

// Meta Cloud API throughput guardrails: sending too many messages too fast
// can trigger Meta's rate limiting or hurt the phone number's quality rating.
// We send in small batches with a delay between batches instead of firing
// everything at once.
const BATCH_SIZE = Number(process.env.WHATSAPP_BROADCAST_BATCH_SIZE ?? 20);
const BATCH_DELAY_MS = Number(process.env.WHATSAPP_BROADCAST_BATCH_DELAY_MS ?? 1000);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export interface BroadcastInput {
  organizationId: string;
  to: string[];
  templateName: string;
  language: string;
  parameters: string[];
}

export interface BroadcastRecipientResult {
  to: string;
  success: boolean;
  metaMessageId?: string;
  error?: string;
}

export interface BroadcastResult {
  total: number;
  sent: number;
  failed: number;
  results: BroadcastRecipientResult[];
}

async function sendSingleTemplate(
  organizationId: string,
  to: string,
  templateName: string,
  language: string,
  parameters: string[]
): Promise<BroadcastRecipientResult> {
  try {
    // Temporarily disabled recent metaWhatsAppService delegation:
    // const result = await metaWhatsAppService.sendOutboundTemplate(
    //   organizationId,
    //   {
    //     to,
    //     templateName,
    //     language,
    //     parameters,
    //     messageLabel: `Broadcast template: ${templateName}`,
    //   }
    // );
    // return { to, success: true, metaMessageId: result.metaMessageId };

    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to,
        type: "template",
        template: {
          name: templateName,
          language: { code: language },
          components: [
            {
              type: "body",
              parameters: parameters.map((value) => ({ type: "text", text: value })),
            },
          ],
        },
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

    const metaMessageId = response.data?.messages?.[0]?.id;

    let conversation = await prisma.whatsAppConversation.findFirst({
      where: { organizationId, phoneNumber: to },
    });

    if (!conversation) {
      conversation = await prisma.whatsAppConversation.create({
        data: {
          organizationId,
          phoneNumber: to,
          metaPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
        },
      });
    }

    const broadcastMessageText = `Broadcast template: ${templateName}`;
    const createdBroadcastMessage = await prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        message: broadcastMessageText,
        metaId: metaMessageId,
      },
    });

    try {
      await activityCaptureService.captureActivity({
        organizationId,
        channel: "WHATSAPP",
        source: "META_WHATSAPP",
        externalId: metaMessageId || createdBroadcastMessage.id,
        leadId: conversation.leadId || undefined,
        contactId: conversation.contactId || undefined,
        dealId: conversation.dealId || undefined,
        payload: {
          metaMessageId: metaMessageId || undefined,
          messageId: createdBroadcastMessage.id,
          from: process.env.WHATSAPP_PHONE_NUMBER_ID || "WHATSAPP_BUSINESS",
          to,
          direction: "OUTBOUND",
          text: broadcastMessageText,
          occurredAt: createdBroadcastMessage.createdAt,
        },
      });
    } catch (captureErr) {
      logger.warn(
        { err: captureErr, conversationId: conversation.id, metaMessageId },
        "Failed to capture outbound WhatsApp broadcast message in ActivityCapture pipeline"
      );
    }

    return { to, success: true, metaMessageId };
  } catch (err: any) {
    const errorMessage =
      err?.response?.data?.error?.message ?? err?.message ?? "Unknown error";
    return { to, success: false, error: errorMessage };
  }
}

// Sends a template to many recipients in rate-limited batches so we don't
// exceed Meta's throughput limits. Batches run sequentially; within a batch,
// sends run in parallel.
export async function sendBroadcast(input: BroadcastInput): Promise<BroadcastResult> {
  const batches = chunk(input.to, BATCH_SIZE);
  const results: BroadcastRecipientResult[] = [];

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    const batchResults = await Promise.all(
      batch.map((to) =>
        sendSingleTemplate(input.organizationId, to, input.templateName, input.language, input.parameters)
      )
    );
    results.push(...batchResults);

    // Don't delay after the last batch
    if (i < batches.length - 1) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  const sent = results.filter((r) => r.success).length;
  return {
    total: results.length,
    sent,
    failed: results.length - sent,
    results,
  };
}