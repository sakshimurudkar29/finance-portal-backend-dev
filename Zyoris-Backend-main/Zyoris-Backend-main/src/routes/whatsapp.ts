import { z } from "zod";
import { prisma } from "../lib/prisma";
import express from "express";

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

    return res.status(200).json({
      success: true,
      message: "WhatsApp send endpoint stub created",
      data: {
        to,
        message,
      },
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
    const payload = webhookSchema.parse(req.body);

    const {
      phoneNumber,
      customerName,
      message,
      metaId,
      phoneNumberId,
    } = payload;

    if (!phoneNumber) {
      return res.status(400).json({
        success: false,
        message: "phoneNumber is required",
      });
    }

    const metaPhoneNumberId = phoneNumberId;

    // Requires a metaPhoneNumberId field in the WhatsAppConversation Prisma model.
    // After adding the field and running a migration, remove the `as any` cast and use the field directly.
    const conversationForOrganization =
      await prisma.whatsAppConversation.findFirst({
        where: {
          metaPhoneNumberId,
        } as any,
        select: {
          organizationId: true,
        },
      });

    if (
      metaPhoneNumberId &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      metaPhoneNumberId !== process.env.WHATSAPP_PHONE_NUMBER_ID
    ) {
      return res.status(400).json({
        success: false,
        message: "Webhook received for unknown WhatsApp phone number",
      });
    }

    if (!metaPhoneNumberId) {
      return res.status(400).json({
        success: false,
        message: "phone_number_id not found in webhook payload",
      });
    }

    if (!conversationForOrganization?.organizationId) {
      return res.status(404).json({
        success: false,
        message: "Organization not found for phone_number_id",
      });
    }

    const organizationId = conversationForOrganization.organizationId;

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

      const conversation =
  await prisma.whatsAppConversation.findUnique({
    where: {
      id,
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


      return res.status(200).json(conversation);
    } catch (err) {
      next(err);
    }
  }
);