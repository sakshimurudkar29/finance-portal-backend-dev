import { z } from "zod";
import { prisma } from "../lib/prisma";
import express from "express";
import axios from "axios";

export const whatsappRouter = express.Router();

const sendMessageSchema = z.object({
  to: z.string().min(10),
  message: z.string().min(1),
});

const webhookSchema = z.object({
  phoneNumber: z.string().optional(),
  customerName: z.string().optional(),
  message: z.string().optional(),
  metaId: z.string().optional(),
  phoneNumberId: z.string().optional(),
}).passthrough();

const metaWebhookSchema = z.object({
  object: z.string().optional(),
  entry: z.array(z.any()).optional(),
}).passthrough();

whatsappRouter.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (
    mode === 'subscribe' &&
    token === process.env.WHATSAPP_VERIFY_TOKEN
  ) {
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
});

/**
 * @openapi
 * /whatsapp/send:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Send WhatsApp message
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - to
 *               - message
 *             properties:
 *               to:
 *                 type: string
 *               message:
 *                 type: string
 *     responses:
 *       200:
 *         description: Message sent successfully
 */


whatsappRouter.post("/send", async (req, res, next) => {
  try {
    const { to, message } = sendMessageSchema.parse(req.body);

    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: {
          body: message,
        },
      },
      {
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
      }
    );

    const metaMessageId =
      response.data?.messages?.[0]?.id;

    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization ID missing",
      });
    }

    let conversation =
      await prisma.whatsAppConversation.findFirst({
        where: {
          phoneNumber: to,
          organizationId,
        },
      });

    if (!conversation) {
      conversation =
        await prisma.whatsAppConversation.create({
          data: {
            organizationId,
            phoneNumber: to,
            metaPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
          },
        });
    } else {
      conversation = await prisma.whatsAppConversation.update({
        where: {
          id: conversation.id,
        },
        data: {
          metaPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
        },
      });
    }

    await prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        message,
        metaId: metaMessageId,
      },
    });

    await prisma.whatsAppConversation.update({
      where: {
        id: conversation.id,
      },
      data: {},
    });

    return res.status(200).json({
      success: true,
      metaMessageId,
    });
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/webhook:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Receive incoming WhatsApp webhook events
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200:
 *         description: Webhook processed successfully
 */
whatsappRouter.post("/webhook", async (req, res, next) => {
  try {
    const body = metaWebhookSchema.parse(req.body);

    const change = body.entry?.[0]?.changes?.[0]?.value;

    if (change?.statuses?.length) {
      return res.status(200).json({
        success: true,
        statusEvent: true,
      });
    }

    const phoneNumber =
      change?.messages?.[0]?.from;

    const customerName =
      change?.contacts?.[0]?.profile?.name;

    const message =
      change?.messages?.[0]?.text?.body;

    const metaId =
      change?.messages?.[0]?.id;

    const metaPhoneNumberId =
      change?.metadata?.phone_number_id;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'phone number missing',
      });
    }

    if (!metaPhoneNumberId) {
      return res.status(400).json({
        success: false,
        message: 'phone_number_id not found in webhook payload',
      });
    }

    const existingConversation =
      await prisma.whatsAppConversation.findFirst({
        where: {
          metaPhoneNumberId,
        },
        select: {
          organizationId: true,
        },
      });

    const organizationId = existingConversation?.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        success: false,
        message: 'Webhook received for unknown WhatsApp phone number',
      });
    }

    if (metaId) {
      const existingMessage =
        await prisma.whatsAppMessage.findFirst({
          where: {
            metaId,
          },
        });

      if (existingMessage) {
        return res.status(200).json({
          success: true,
          duplicate: true,
        });
      }
    }

    const existingLead = await prisma.lead.findFirst({
      where: {
        phone: phoneNumber,
        organizationId,
      },
    });

    const existingContact = await prisma.contact.findFirst({
      where: {
        phone: phoneNumber,
        organizationId,
      },
    });

    const activeDeal = existingContact
      ? await prisma.deal.findFirst({
          where: {
            contactId: existingContact.id,
            organizationId,
            stage: {
              notIn: ["WON", "LOST"],
            },
          },
          orderBy: {
            createdAt: "desc",
          },
        })
      : null;

    let conversation =
      await prisma.whatsAppConversation.findFirst({
        where: {
          phoneNumber,
          organizationId,
        },
      });

    if (!conversation) {
      conversation =
        await prisma.whatsAppConversation.create({
          data: {
            organizationId,
            phoneNumber,
            customerName,
            leadId: existingLead?.id,
            contactId: existingContact?.id,
            dealId: activeDeal?.id,
            metaPhoneNumberId,
          },
        });
    }

    if (
      conversation &&
      (!conversation.contactId || !conversation.dealId)
    ) {
      conversation = await prisma.whatsAppConversation.update({
        where: {
          id: conversation.id,
        },
        data: {
          contactId: conversation.contactId ?? existingContact?.id,
          dealId: conversation.dealId ?? activeDeal?.id,
        },
      });
    }

    let leadId = existingLead?.id;

    if (!existingLead) {
      const newLead = await prisma.lead.create({
        data: {
          organizationId,
          name: customerName || phoneNumber || "WhatsApp Lead",
          phone: phoneNumber,
          source: "WHATSAPP",
        },
      });

      leadId = newLead.id;

      conversation =
        await prisma.whatsAppConversation.update({
          where: {
            id: conversation.id,
          },
          data: {
            leadId: newLead.id,
            contactId: existingContact?.id,
            dealId: activeDeal?.id,
          },
        });
    }

    await prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: "INBOUND",
        message: message || "",
        metaId,
      },
    });

    await prisma.whatsAppConversation.update({
      where: {
        id: conversation.id,
      },
      data: {
        customerName: customerName ?? conversation.customerName,
      },
    });

    return res.status(200).json({
      success: true,
      conversationId: conversation.id,
      leadId,
      dealId: activeDeal?.id,
    });
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/conversations:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Get all WhatsApp conversations
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of conversations
 */
whatsappRouter.get("/conversations", async (req, res, next) => {
  try {
    const user = req.user as any;
    if (!user?.organizationId) {
      return res.status(400).json({
        success: false,
        message: "Organization ID missing",
      });
    }

    const conversations =
      await prisma.whatsAppConversation.findMany({
        where: {
          organizationId: user.organizationId,
        },
        include: {
  _count: {
    select: {
      messages: true,
    },
  },
  messages: {
    take: 1,
    orderBy: {
      createdAt: "desc",
    },
  },
  lead: {
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      status: true,
    },
  },
  contact: {
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
    },
  },
  deal: {
    select: {
      id: true,
      name: true,
      stage: true,
      amount: true,
    },
  },
},
        orderBy: {
          updatedAt: "desc",
        },
      });

    return res.status(200).json(conversations);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/conversations/{id}/messages:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Get messages for a WhatsApp conversation
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Conversation messages
 */
whatsappRouter.get(
  "/conversations/:id/messages",
  async (req, res, next) => {
    try {
      const paramsSchema = z.object({
        id: z.string().min(1),
      });

      const { id } = paramsSchema.parse(req.params);

      const user = req.user as any;
      if (!user?.organizationId) {
        return res.status(400).json({
          success: false,
          message: "Organization ID missing",
        });
      }

      const conversation =
  await prisma.whatsAppConversation.findFirst({
    where: {
      id,
      organizationId: user.organizationId,
    },
    include: {
      lead: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          status: true,
        },
      },
      contact: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
        },
      },
      deal: {
        select: {
          id: true,
          name: true,
          stage: true,
          amount: true,
        },
      },
      messages: {
        orderBy: {
          createdAt: "asc",
        },
      },
    },
  });

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: 'Conversation not found',
        });
      }

      return res.status(200).json(conversation);
    } catch (err) {
      next(err);
    }
  }
);