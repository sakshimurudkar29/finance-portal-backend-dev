import { prisma as defaultPrisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { logger } from "../../shared/logger";
import { normalizePhone } from "../../utils/identityNormalization";

export interface WhatsAppContextQueryCriteria {
  conversationId?: string | null;
  leadId?: string | null;
  contactId?: string | null;
  dealId?: string | null;
  customerId?: string | null;
  phoneNumber?: string | null;
}

export interface WhatsAppContextOptions {
  maxConversations?: number;
  maxMessagesPerConversation?: number;
  maxTotalMessages?: number;
  maxCharsPerMessage?: number;
  maxTotalChars?: number;
  daysWindow?: number;
  tx?: any;
}

export interface WhatsAppMessageSignal {
  id: string;
  conversationId: string;
  direction: "INBOUND" | "OUTBOUND";
  text: string;
  mediaType: string | null;
  metaId: string | null;
  // source?: "META_CLOUD_API" | "WHATSAPP_WEB";
  createdAt: string;
}

export interface WhatsAppConversationBrief {
  conversationId: string;
  phoneNumber: string;
  customerName: string | null;
  leadId: string | null;
  contactId: string | null;
  dealId: string | null;
  labels: string[];
  // source?: "META_CLOUD_API" | "WHATSAPP_WEB";
  messageCount: number;
  lastMessageAt: string | null;
  lastDirection: "INBOUND" | "OUTBOUND" | null;
  recentMessages: WhatsAppMessageSignal[];
}

export interface WhatsAppEntityContext {
  hasConversations: boolean;
  conversationCount: number;
  totalMessagesRetrieved: number;
  inboundCount: number;
  outboundCount: number;
  lastInteractionAt: string | null;
  conversations: WhatsAppConversationBrief[];
  formattedTranscript: string;
  signalHighlights: string[];
  truncated: boolean;
}

export class WhatsAppAiContextService {
  /**
   * Formats a single WhatsApp message safely, handling media attachments and length truncation.
   */
  public formatMessageText(
    msg: {
      message?: string | null;
      mediaType?: string | null;
      mediaCaption?: string | null;
    },
    maxCharsPerMessage = 500
  ): string {
    const rawText = (msg.message || "").trim();
    const caption = (msg.mediaCaption || "").trim();
    const mediaTag = msg.mediaType ? `[${msg.mediaType}]` : "";

    let text = "";
    if (mediaTag) {
      if (rawText && rawText !== mediaTag) {
        text = rawText.startsWith(mediaTag) ? rawText : `${mediaTag} ${rawText}`;
      } else if (caption) {
        text = `${mediaTag} ${caption}`;
      } else {
        text = mediaTag;
      }
    } else {
      text = rawText || "[WhatsApp message]";
    }

    if (maxCharsPerMessage > 0 && text.length > maxCharsPerMessage) {
      return `${text.slice(0, maxCharsPerMessage)}...`;
    }

    return text;
  }

  /**
   * Generates normalized and digits-only phone variants to match Meta Cloud API phone formats.
   */
  public getPhoneVariants(phone?: string | null): string[] {
    if (!phone || typeof phone !== "string") return [];
    const trimmed = phone.trim();
    if (!trimmed) return [];

    const normalized = normalizePhone(trimmed);
    const digitsOnly = trimmed.replace(/\D/g, "");

    return Array.from(
      new Set(
        [trimmed, normalized, digitsOnly].filter(
          (val): val is string => Boolean(val && val.length >= 7)
        )
      )
    );
  }

  /**
   * Returns an empty, safe default context when no conversations exist.
   */
  public emptyContext(): WhatsAppEntityContext {
    return {
      hasConversations: false,
      conversationCount: 0,
      totalMessagesRetrieved: 0,
      inboundCount: 0,
      outboundCount: 0,
      lastInteractionAt: null,
      conversations: [],
      formattedTranscript: "No recent WhatsApp messages",
      signalHighlights: [],
      truncated: false,
    };
  }

  /**
   * Retrieves, normalizes, and bounds WhatsApp conversations and messages for a CRM entity.
   * Strictly enforces organizationId multi-tenant isolation.
   */
  public async getWhatsAppContextForEntity(
    organizationId: string,
    criteria: WhatsAppContextQueryCriteria,
    options: WhatsAppContextOptions = {}
  ): Promise<WhatsAppEntityContext> {
    if (!organizationId || typeof organizationId !== "string" || !organizationId.trim()) {
      throw AppError.badRequest("Organization ID is required for WhatsApp AI context retrieval.");
    }

    const tx = options.tx || defaultPrisma;
    if (!tx?.whatsAppConversation?.findMany) {
      return this.emptyContext();
    }

    const maxConversations = options.maxConversations ?? 5;
    const maxMessagesPerConversation = options.maxMessagesPerConversation ?? 30;
    const maxTotalMessages = options.maxTotalMessages ?? 50;
    const maxCharsPerMessage = options.maxCharsPerMessage ?? 500;
    const maxTotalChars = options.maxTotalChars ?? 6000;

    const conversationIds = new Set<string>();
    const leadIds = new Set<string>();
    const contactIds = new Set<string>();
    const dealIds = new Set<string>();
    const phoneVariants = new Set<string>();

    if (criteria.conversationId) conversationIds.add(criteria.conversationId);
    if (criteria.leadId) leadIds.add(criteria.leadId);
    if (criteria.contactId) contactIds.add(criteria.contactId);
    if (criteria.dealId) dealIds.add(criteria.dealId);
    if (criteria.phoneNumber) {
      for (const variant of this.getPhoneVariants(criteria.phoneNumber)) {
        phoneVariants.add(variant);
      }
    }

    if (criteria.customerId && tx.customer?.findFirst) {
      try {
        const customer = await tx.customer.findFirst({
          where: { id: criteria.customerId, organizationId },
        });
        if (customer) {
          if (customer.leadId) leadIds.add(customer.leadId);
          if (customer.contactId) contactIds.add(customer.contactId);
          for (const variant of this.getPhoneVariants(customer.phone)) {
            phoneVariants.add(variant);
          }
          for (const variant of this.getPhoneVariants(customer.normalizedPhone)) {
            phoneVariants.add(variant);
          }

          if (tx.deal?.findMany) {
            try {
              const customerDeals = await tx.deal.findMany({
                where: { customerId: customer.id, organizationId },
                select: { id: true },
                take: 10,
              });
              if (Array.isArray(customerDeals)) {
                for (const d of customerDeals) {
                  if (d?.id) dealIds.add(d.id);
                }
              }
            } catch {}
          }
        }
      } catch (err) {
        logger.debug({ err, customerId: criteria.customerId }, "Customer hydration skipped in WhatsApp context");
      }
    }

    if (criteria.dealId && tx.deal?.findFirst) {
      try {
        const deal = await tx.deal.findFirst({
          where: { id: criteria.dealId, organizationId },
        });
        if (deal) {
          if (deal.contactId) contactIds.add(deal.contactId);
          if (deal.leadId) leadIds.add(deal.leadId);
        }
      } catch {}
    }

    if (phoneVariants.size === 0) {
      if (contactIds.size > 0 && tx.contact?.findFirst) {
        try {
          const firstContactId = Array.from(contactIds)[0];
          const contact = await tx.contact.findFirst({
            where: { id: firstContactId, organizationId },
          });
          if (contact?.phone) {
            for (const variant of this.getPhoneVariants(contact.phone)) {
              phoneVariants.add(variant);
            }
          }
        } catch {}
      }
      if (leadIds.size > 0 && tx.lead?.findFirst) {
        try {
          const firstLeadId = Array.from(leadIds)[0];
          const lead = await tx.lead.findFirst({
            where: { id: firstLeadId, organizationId },
          });
          if (lead?.phone) {
            for (const variant of this.getPhoneVariants(lead.phone)) {
              phoneVariants.add(variant);
            }
          }
        } catch {}
      }
    }

    const orConditions: any[] = [];
    if (conversationIds.size > 0) {
      const arr = Array.from(conversationIds);
      orConditions.push(arr.length === 1 ? { id: arr[0] } : { id: { in: arr } });
    }
    if (leadIds.size > 0) {
      const arr = Array.from(leadIds);
      orConditions.push(arr.length === 1 ? { leadId: arr[0] } : { leadId: { in: arr } });
    }
    if (contactIds.size > 0) {
      const arr = Array.from(contactIds);
      orConditions.push(arr.length === 1 ? { contactId: arr[0] } : { contactId: { in: arr } });
    }
    if (dealIds.size > 0) {
      const arr = Array.from(dealIds);
      orConditions.push(arr.length === 1 ? { dealId: arr[0] } : { dealId: { in: arr } });
    }
    if (phoneVariants.size > 0) {
      const arr = Array.from(phoneVariants);
      orConditions.push(arr.length === 1 ? { phoneNumber: arr[0] } : { phoneNumber: { in: arr } });
    }

    if (orConditions.length === 0) {
      return this.emptyContext();
    }

    const cutoffDate = options.daysWindow
      ? new Date(Date.now() - options.daysWindow * 24 * 60 * 60 * 1000)
      : undefined;

    let conversationsRaw: any[] = [];
    try {
      conversationsRaw = await tx.whatsAppConversation.findMany({
        where: {
          organizationId,
          OR: orConditions,
        },
        include: {
          messages: {
            ...(cutoffDate ? { where: { createdAt: { gte: cutoffDate } } } : {}),
            orderBy: { createdAt: "desc" },
            take: maxMessagesPerConversation,
          },
        },
        orderBy: { updatedAt: "desc" },
        take: maxConversations,
      });
    } catch (err) {
      logger.warn({ err, organizationId }, "Failed to query WhatsApp conversations for AI context");
      return this.emptyContext();
    }

    if (!Array.isArray(conversationsRaw) || conversationsRaw.length === 0) {
      return this.emptyContext();
    }

    const authorizedConversations = conversationsRaw.filter(
      (c) => c && c.organizationId === organizationId
    );

    if (authorizedConversations.length === 0) {
      return this.emptyContext();
    }

    let inboundCount = 0;
    let outboundCount = 0;
    let lastInteractionDate: Date | null = null;
    let truncated = false;

    const allMessages: WhatsAppMessageSignal[] = [];
    const conversationBriefs: WhatsAppConversationBrief[] = [];

    for (const conv of authorizedConversations) {
      const rawMessages = Array.isArray(conv.messages) ? conv.messages : [];
      const mappedMessages: WhatsAppMessageSignal[] = [];

      for (const m of rawMessages) {
        const direction: "INBOUND" | "OUTBOUND" =
          m.direction === "OUTBOUND" ? "OUTBOUND" : "INBOUND";
        if (direction === "INBOUND") inboundCount++;
        else outboundCount++;

        const createdDate = m.createdAt ? new Date(m.createdAt) : new Date();
        if (!lastInteractionDate || createdDate > lastInteractionDate) {
          lastInteractionDate = createdDate;
        }

        const formattedText = this.formatMessageText(m, maxCharsPerMessage);
        if (
          m.message &&
          maxCharsPerMessage > 0 &&
          m.message.trim().length > maxCharsPerMessage
        ) {
          truncated = true;
        }

        const signal: WhatsAppMessageSignal = {
          id: m.id,
          conversationId: conv.id,
          direction,
          text: formattedText,
          mediaType: m.mediaType || null,
          metaId: m.metaId || null,
          createdAt: createdDate.toISOString(),
        };

        mappedMessages.push(signal);
        allMessages.push(signal);
      }

      mappedMessages.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );

      const latestMsg = mappedMessages[mappedMessages.length - 1] || null;

      conversationBriefs.push({
        conversationId: conv.id,
        phoneNumber: conv.phoneNumber,
        customerName: conv.customerName || null,
        leadId: conv.leadId || null,
        contactId: conv.contactId || null,
        dealId: conv.dealId || null,
        labels: Array.isArray(conv.labels) ? conv.labels : [],
        messageCount: mappedMessages.length,
        lastMessageAt: latestMsg ? latestMsg.createdAt : null,
        lastDirection: latestMsg ? latestMsg.direction : null,
        recentMessages: mappedMessages,
      });
    }

    allMessages.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    if (allMessages.length > maxTotalMessages) {
      truncated = true;
    }
    const recentSlice = allMessages.slice(0, maxTotalMessages);

    const budgetedLinesNewestFirst: string[] = [];
    let currentChars = 0;

    for (const msg of recentSlice) {
      const line = `[${msg.createdAt}] ${msg.direction}: ${msg.text}`;
      const lineLength = line.length + 1;
      if (maxTotalChars > 0 && currentChars + lineLength > maxTotalChars) {
        truncated = true;
        if (budgetedLinesNewestFirst.length === 0) {
          budgetedLinesNewestFirst.push(line.slice(0, Math.max(50, maxTotalChars - 3)) + "...");
        }
        break;
      }
      budgetedLinesNewestFirst.push(line);
      currentChars += lineLength;
    }

    const chronologicalLines = budgetedLinesNewestFirst.reverse();
    const formattedTranscript =
      chronologicalLines.length > 0
        ? chronologicalLines.join("\n")
        : "No recent WhatsApp messages";

    const signalHighlights = recentSlice.slice(0, 5).map((m) => {
      const preview = m.text.length > 120 ? `${m.text.slice(0, 120)}...` : m.text;
      return `WHATSAPP_${m.direction}: ${preview}`;
    });

    return {
      hasConversations: true,
      conversationCount: conversationBriefs.length,
      totalMessagesRetrieved: allMessages.length,
      inboundCount,
      outboundCount,
      lastInteractionAt: lastInteractionDate ? lastInteractionDate.toISOString() : null,
      conversations: conversationBriefs,
      formattedTranscript,
      signalHighlights,
      truncated,
    };
  }
}

export const whatsAppAiContextService = new WhatsAppAiContextService();

