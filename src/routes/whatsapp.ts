import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import multer from "multer";
import FormData from "form-data";
import express from "express";
import axios from "axios";
import { AppError } from "../shared/error";
import { requireAuth } from "../middleware/auth";
import { getIO } from "../lib/socket";
import { sendBroadcast } from "../services/whatsappBroadcast.service";
import { whatsappLeadExtractionService } from "../services/ai/whatsappLeadExtraction.service";
import { logger } from "../shared/logger";
import { whatsAppAiService } from "../services/ai/whatsAppAi.service";
import { CommunicationNotificationAdapter } from "../services/notification/adapters/communicationNotification.adapter";
import { activityCaptureService } from "../services/activityCapture/activityCapture.service";
import { normalizePhone } from "../utils/identityNormalization";
// Temporarily disabled recent WhatsApp integration service imports:
// import {
//   extractExternalMessageId,
//   metaWhatsAppService,
//   OFFICIAL_META_WHATSAPP_CAPABILITIES,
//   OFFICIAL_META_WHATSAPP_LIMITATIONS,
//   resolveWhatsAppConversationSource,
//   resolveWhatsAppMessageSource,
// } from "../services/whatsapp/metaWhatsApp.service";

export const whatsappRouter = express.Router();

const mediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 16 * 1024 * 1024 }, // WhatsApp's media size ceiling
});

const businessProfileUpdateSchema = z.object({
  about: z.string().max(139).optional(),
  address: z.string().max(256).optional(),
  description: z.string().max(256).optional(),
  email: z.string().email().optional(),
  vertical: z.string().optional(),
  websites: z.array(z.string().url()).max(2).optional(),
});

const sendMessageSchema = z.object({
  to: z.string().min(10),
  message: z.string().optional(),
  mediaType: z.enum(["IMAGE", "DOCUMENT", "AUDIO", "VIDEO", "STICKER"]).optional(),
  mediaUrl: z.string().url().optional(),
  mediaCaption: z.string().optional(),
}).refine(
  (data) => data.message || (data.mediaType && data.mediaUrl),
  { message: "Either 'message' or both 'mediaType' and 'mediaUrl' are required." }
);

const sendTemplateSchema = z.object({
  to: z.string().min(10),
  templateName: z.string().min(1),
  language: z.string().default("en_US"),
  parameters: z.array(z.string()).default([]),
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

const assignConversationSchema = z.object({
  assignedToId: z.string().nullable(),
});


const labelsConversationSchema = z.object({
  labels: z.array(z.string().min(1)).max(20),
});

const pinConversationSchema = z.object({
  pinned: z.boolean(),
});

const archiveConversationSchema = z.object({
  archived: z.boolean(),
});

const broadcastSchema = z.object({
  to: z.array(z.string().min(10)).min(1).max(1000),
  templateName: z.string().min(1),
  language: z.string().default("en_US"),
  parameters: z.array(z.string()).default([]),
});
const conversationIdSchema = z.object({
  id: z.string().min(1),
});

// Temporarily disabled recent Meta Embedded Signup & Coexistence schemas:
// const coexistenceSyncSchema = z.object({
//   syncType: z.enum(["history", "smb_app_state_sync"]).default("history"),
//   phoneNumberId: z.string().min(1).optional(),
// });
//
// const embeddedSignupSessionSchema = z
//   .object({
//     enableCoexistence: z.boolean().optional().default(true),
//     redirectUri: z.string().url().optional(),
//   })
//   .optional()
//   .default({ enableCoexistence: true });
//
// const embeddedSignupCallbackSchema = z.object({
//   code: z.string().trim().min(1),
//   state: z.string().trim().min(1).optional(),
//   wabaId: z.string().trim().min(1).optional(),
//   phoneNumberId: z.string().trim().min(1).optional(),
//   businessId: z.string().trim().min(1).optional(),
//   finishType: z.string().trim().min(1).optional(),
//   isCoexistence: z.boolean().optional(),
//   redirectUri: z.string().url().optional(),
//   syncHistory: z.boolean().optional().default(true),
//   syncContacts: z.boolean().optional().default(true),
// });
//
// const disconnectSchema = z
//   .object({
//     unsubscribeWebhooks: z.boolean().optional().default(false),
//   })
//   .optional()
//   .default({ unsubscribeWebhooks: false });

// NOTE: No requireAuth on this route — Meta calls it directly for webhook verification.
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

// Temporarily disabled recent Meta Embedded Signup, Coexistence & Connection routes:
// /**
//  * @openapi
//  * /whatsapp/embedded-signup/config:
//  *   get:
//  *     tags: [WhatsApp]
//  *     summary: Get non-sensitive Meta Embedded Signup & Coexistence configuration for the organization
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: Embedded Signup configuration and capability matrix
//  */
// whatsappRouter.get(
//   "/embedded-signup/config",
//   requireAuth,
//   async (req, res, next) => {
//     try {
//       const organizationId = req.user?.organizationId;
//       if (!organizationId) {
//         return res.status(400).json({
//           success: false,
//           message: "Organization ID missing",
//         });
//       }
//
//       const config = metaWhatsAppService.getEmbeddedSignupConfig(organizationId);
//       return res.status(200).json({
//         success: true,
//         data: config,
//       });
//     } catch (err) {
//       return next(err);
//     }
//   }
// );
//
// /**
//  * @openapi
//  * /whatsapp/embedded-signup/session:
//  *   post:
//  *     tags: [WhatsApp]
//  *     summary: Initiate an organization-scoped Meta Embedded Signup session (with WhatsApp Business App Coexistence QR support)
//  *     security:
//  *       - bearerAuth: []
//  *     requestBody:
//  *       required: false
//  *       content:
//  *         application/json:
//  *           schema:
//  *             type: object
//  *             properties:
//  *               enableCoexistence:
//  *                 type: boolean
//  *                 default: true
//  *               redirectUri:
//  *                 type: string
//  *     responses:
//  *       200:
//  *         description: Signed Embedded Signup session state and FB.login launch parameters
//  */
// whatsappRouter.post(
//   "/embedded-signup/session",
//   requireAuth,
//   async (req, res, next) => {
//     try {
//       const organizationId = req.user?.organizationId;
//       if (!organizationId) {
//         return res.status(400).json({
//           success: false,
//           message: "Organization ID missing",
//         });
//       }
//
//       const input = embeddedSignupSessionSchema.parse(req.body ?? {});
//       const session = await metaWhatsAppService.createEmbeddedSignupSession(
//         organizationId,
//         req.user?.userId,
//         {
//           enableCoexistence: input.enableCoexistence,
//           redirectUri: input.redirectUri,
//         }
//       );
//
//       return res.status(200).json({
//         success: true,
//         data: session,
//       });
//     } catch (err) {
//       return next(err);
//     }
//   }
// );
//
// /**
//  * @openapi
//  * /whatsapp/embedded-signup/callback:
//  *   post:
//  *     tags: [WhatsApp]
//  *     summary: Complete Meta Embedded Signup, exchange OAuth code, encrypt credentials in vault, subscribe webhooks, and trigger Coexistence sync
//  *     security:
//  *       - bearerAuth: []
//  *     requestBody:
//  *       required: true
//  *       content:
//  *         application/json:
//  *           schema:
//  *             type: object
//  *             required: [code]
//  *             properties:
//  *               code:
//  *                 type: string
//  *               state:
//  *                 type: string
//  *               wabaId:
//  *                 type: string
//  *               phoneNumberId:
//  *                 type: string
//  *               businessId:
//  *                 type: string
//  *               finishType:
//  *                 type: string
//  *               isCoexistence:
//  *                 type: boolean
//  *               syncHistory:
//  *                 type: boolean
//  *               syncContacts:
//  *                 type: boolean
//  *     responses:
//  *       200:
//  *         description: Embedded Signup completed and organization connected
//  */
// whatsappRouter.post(
//   "/embedded-signup/callback",
//   requireAuth,
//   async (req, res, next) => {
//     try {
//       const organizationId = req.user?.organizationId;
//       if (!organizationId) {
//         return res.status(400).json({
//           success: false,
//           message: "Organization ID missing",
//         });
//       }
//
//       const input = embeddedSignupCallbackSchema.parse(req.body);
//       const result = await metaWhatsAppService.completeEmbeddedSignup(
//         organizationId,
//         input,
//         req.user?.userId
//       );
//
//       return res.status(200).json({
//         success: true,
//         data: result,
//       });
//     } catch (err) {
//       return next(err);
//     }
//   }
// );
//
// /**
//  * @openapi
//  * /whatsapp/connection:
//  *   get:
//  *     tags: [WhatsApp]
//  *     summary: Get sanitized organization-level WhatsApp connection status and capabilities
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: Connection status
//  */
// whatsappRouter.get("/connection", requireAuth, async (req, res, next) => {
//   try {
//     const organizationId = req.user?.organizationId;
//     if (!organizationId) {
//       return res.status(400).json({
//         success: false,
//         message: "Organization ID missing",
//       });
//     }
//
//     const status = await metaWhatsAppService.getConnectionStatus(organizationId);
//     return res.status(200).json({
//       success: true,
//       data: status,
//     });
//   } catch (err) {
//     return next(err);
//   }
// });
//
// /**
//  * @openapi
//  * /whatsapp/disconnect:
//  *   post:
//  *     tags: [WhatsApp]
//  *     summary: Disconnect the organization's WhatsApp integration and deactivate stored vault credentials
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: Organization WhatsApp connection disconnected
//  */
// whatsappRouter.post("/disconnect", requireAuth, async (req, res, next) => {
//   try {
//     const organizationId = req.user?.organizationId;
//     if (!organizationId) {
//       return res.status(400).json({
//         success: false,
//         message: "Organization ID missing",
//       });
//     }
//
//     const input = disconnectSchema.parse(req.body ?? {});
//     const result = await metaWhatsAppService.disconnectOrganizationWhatsApp(
//       organizationId,
//       {
//         unsubscribeWebhooks: input.unsubscribeWebhooks,
//       }
//     );
//
//     return res.status(200).json({
//       success: true,
//       data: result,
//     });
//   } catch (err) {
//     return next(err);
//   }
// });

/**
 * @openapi
 * /whatsapp/send:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Send WhatsApp message (text or media)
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
 *             properties:
 *               to:
 *                 type: string
 *               message:
 *                 type: string
 *               mediaType:
 *                 type: string
 *                 enum: [IMAGE, DOCUMENT, AUDIO, VIDEO, STICKER]
 *               mediaUrl:
 *                 type: string
 *               mediaCaption:
 *                 type: string
 *     responses:
 *       200:
 *         description: Message sent successfully
 */
whatsappRouter.post("/send", requireAuth, async (req, res, next) => {
  try {
    const { to, message, mediaType, mediaUrl, mediaCaption } = sendMessageSchema.parse(req.body);

    const metaMediaTypeMap: Record<string, string> = {
      IMAGE: "image",
      DOCUMENT: "document",
      AUDIO: "audio",
      VIDEO: "video",
      STICKER: "sticker",
    };

    const payload = mediaType && mediaUrl
      ? {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: metaMediaTypeMap[mediaType],
        [metaMediaTypeMap[mediaType]]: {
          link: mediaUrl,
          ...(mediaCaption && mediaType !== "STICKER" && mediaType !== "AUDIO" ? { caption: mediaCaption } : {}),
        },
      }
      : {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: "text",
        text: {
          body: message,
        },
      };

    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      payload,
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

// Temporarily disabled recent metaWhatsAppService.sendOutboundMessage delegation:
//     const result = await metaWhatsAppService.sendOutboundMessage(
//       organizationId,
//       {
//         to,
//         message,
//         mediaType,
//         mediaUrl,
//         mediaCaption,
//       },
//       { userId: req.user?.userId }
//     );
//
//     return res.status(200).json({
//       success: true,
//       metaMessageId: result.metaMessageId,
//     });
//   } catch (err) {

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

    const outboundMessageText = message ?? (mediaCaption || `[${mediaType || "MEDIA"}]`);

    const createdOutboundMessage = await prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        message: outboundMessageText,
        metaId: metaMessageId,
        mediaType: mediaType as any,
        mediaUrl,
        mediaCaption,
      },
    });

    try {
      await activityCaptureService.captureActivity({
        organizationId,
        createdById: req.user?.userId,
        channel: "WHATSAPP",
        source: "META_WHATSAPP",
        externalId: metaMessageId || createdOutboundMessage.id,
        leadId: conversation.leadId || undefined,
        contactId: conversation.contactId || undefined,
        dealId: conversation.dealId || undefined,
        payload: {
          metaMessageId: metaMessageId || undefined,
          messageId: createdOutboundMessage.id,
          from: process.env.WHATSAPP_PHONE_NUMBER_ID || "WHATSAPP_BUSINESS",
          to,
          direction: "OUTBOUND",
          text: outboundMessageText,
          mediaUrl: mediaUrl || null,
          occurredAt: createdOutboundMessage.createdAt,
        },
      });
    } catch (captureErr) {
      logger.warn(
        { err: captureErr, conversationId: conversation.id, metaMessageId },
        "Failed to capture outbound WhatsApp message in ActivityCapture pipeline"
      );
    }

    getIO().to(`org:${organizationId}`).emit("whatsapp:message", {
      conversationId: conversation.id,
      direction: "OUTBOUND",
      message: outboundMessageText,
      mediaType,
      mediaUrl,
      mediaCaption,
      createdAt: new Date().toISOString(),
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
  }/* catch (err) {
    next(err);
  }*/catch (err: any) {
  console.log("ERROR RESPONSE:", err.response?.data);
  console.log("STATUS:", err.response?.status);
  console.log("MESSAGE:", err.message);
  next(err);
}
});

/**
 * @openapi
 * /whatsapp/send-template:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Send approved Meta template message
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
 *               - templateName
 *             properties:
 *               to:
 *                 type: string
 *                 example: 919876543210
 *               templateName:
 *                 type: string
 *                 example: welcome_template
 *               language:
 *                 type: string
 *                 example: en_US
 *               parameters:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Template sent successfully
 */
whatsappRouter.post("/send-template", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;

    if (!user.organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const input = sendTemplateSchema.parse(req.body);

// Temporarily disabled recent metaWhatsAppService.sendOutboundTemplate delegation:
//     const result = await metaWhatsAppService.sendOutboundTemplate(
//       user.organizationId,
//       {
//         to: input.to,
//         templateName: input.templateName,
//         language: input.language,
//         parameters: input.parameters,
//       },
//       { userId: user.userId }
//     );
//
//     return res.status(200).json({
//       success: true,
//       metaMessageId: result.metaMessageId,
//     });

    const response = await axios.post(
      `https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        messaging_product: "whatsapp",
        to: input.to,
        type: "template",
        template: {
          name: input.templateName,
          language: {
            code: input.language,
          },
          components: [
            {
              type: "body",
              parameters: input.parameters.map((value) => ({
                type: "text",
                text: value,
              })),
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
      where: {
        organizationId: user.organizationId,
        phoneNumber: input.to,
      },
    });

    if (!conversation) {
      conversation = await prisma.whatsAppConversation.create({
        data: {
          organizationId: user.organizationId,
          phoneNumber: input.to,
          metaPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID,
        },
      });
    }

    const templateMessageText = `Template: ${input.templateName}`;

    const createdTemplateMessage = await prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: "OUTBOUND",
        message: templateMessageText,
        metaId: metaMessageId,
      },
    });

    try {
      await activityCaptureService.captureActivity({
        organizationId: user.organizationId,
        createdById: user.userId,
        channel: "WHATSAPP",
        source: "META_WHATSAPP",
        externalId: metaMessageId || createdTemplateMessage.id,
        leadId: conversation.leadId || undefined,
        contactId: conversation.contactId || undefined,
        dealId: conversation.dealId || undefined,
        payload: {
          metaMessageId: metaMessageId || undefined,
          messageId: createdTemplateMessage.id,
          from: process.env.WHATSAPP_PHONE_NUMBER_ID || "WHATSAPP_BUSINESS",
          to: input.to,
          direction: "OUTBOUND",
          text: templateMessageText,
          occurredAt: createdTemplateMessage.createdAt,
        },
      });
    } catch (captureErr) {
      logger.warn(
        { err: captureErr, conversationId: conversation.id, metaMessageId },
        "Failed to capture outbound WhatsApp template in ActivityCapture pipeline"
      );
    }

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
  let metaId: string | undefined;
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

    const incomingMessage = change?.messages?.[0];
    const messageType = incomingMessage?.type;

    const metaMediaTypeReverseMap: Record<string, string> = {
      image: "IMAGE",
      document: "DOCUMENT",
      audio: "AUDIO",
      video: "VIDEO",
      sticker: "STICKER",
    };

    const isMediaMessage = messageType && metaMediaTypeReverseMap[messageType];

    const message = isMediaMessage
      ? (incomingMessage?.[messageType]?.caption ?? "")
      : incomingMessage?.text?.body;

    const mediaType = isMediaMessage ? metaMediaTypeReverseMap[messageType] : undefined;
    const mediaMetaId = isMediaMessage ? incomingMessage?.[messageType]?.id : undefined;
    const mediaMimeType = isMediaMessage ? incomingMessage?.[messageType]?.mime_type : undefined;

    metaId = incomingMessage?.id;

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

    if (!metaId) {
      return res.status(400).json({ success: false, message: "message id missing from webhook payload" });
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

    let organizationId = existingConversation?.organizationId;

    // FIX: Fallback to the primary organization if the Meta Phone ID isn't registered to a conversation yet.
    // This allows testing and receiving the very first inbound message.
    if (!organizationId) {
      const fallbackOrg = await prisma.organization.findFirst();
      if (fallbackOrg) {
        organizationId = fallbackOrg.id;
      }
    }

    if (!organizationId) {
      return res.status(400).json({
        success: false,
        message: 'Webhook received for unknown WhatsApp phone number, and no organizations found in DB',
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

    let conversation = await prisma.whatsAppConversation.upsert({
      where: { organizationId_phoneNumber: { organizationId, phoneNumber } },
      create: {
        organizationId,
        phoneNumber,
        customerName,
        leadId: existingLead?.id,
        contactId: existingContact?.id,
        dealId: activeDeal?.id,
        metaPhoneNumberId,
      },
      update: {
        customerName: customerName ?? undefined,
        metaPhoneNumberId: metaPhoneNumberId ?? undefined,
        leadId: existingLead?.id,
        contactId: existingContact?.id,
        dealId: activeDeal?.id,
      },
    });

    let leadId = existingLead?.id;

    // === AUTO-CREATE LEAD for unknown numbers (atomic transaction) ===
    if (!existingLead && !existingContact) {
      logger.info(
        { phoneNumber, organizationId, customerName, message: message?.substring(0, 100) },
        "Creating new lead from WhatsApp webhook"
      );

      let leadName = customerName || phoneNumber || "WhatsApp Lead";
      const leadSource = "WHATSAPP";
      let city: string | undefined;
      let aiExtractionResult: any = null;

      // Try AI extraction with graceful error handling
      if (message) {
        try {
          const extraction = await whatsappLeadExtractionService.extractLeadFromMessage(message, phoneNumber);
          if (extraction?.isPotentialLead && extraction.confidence >= 0.75) {
            aiExtractionResult = extraction;
            leadName = extraction.extractedData.name || leadName;
            city = extraction.extractedData.city || undefined;
          }
        } catch (aiErr) {
          logger.warn({ err: aiErr, phoneNumber }, "AI extraction failed, proceeding with default lead creation");
        }
      }

      // Atomic transaction: create lead + activity + link conversation
      const result = await prisma.$transaction(async (tx) => {
        // Double-check no lead exists yet (idempotency inside transaction)
        const existingInTx = await tx.lead.findFirst({
          where: {
            organizationId,
            phone: phoneNumber,
          },
          select: {
            id: true,
          },
        });
        const normalizedPhone = normalizePhone(phoneNumber);
        const newLead = await tx.lead.create({
          data: {
            organizationId,
            name: leadName,
            phone: phoneNumber,
            normalizedPhone,
            email: null,
            normalizedEmail: null,
            company: null,
            source: leadSource,
            status: "NEW",
            city: city || null,
            budget: aiExtractionResult?.extractedData?.budget || null,
          },
        });

        if (!existingInTx && aiExtractionResult) {
          await tx.leadActivity.create({
            data: {
              leadId: newLead.id,
              type: "NOTE_ADDED",
              message: "🤖 Auto-Detected via WhatsApp AI\n\nExtracted Details:\n- Interest: " + (aiExtractionResult.extractedData.interest || "N/A") + "\n- Budget: " + (aiExtractionResult.extractedData.budget || "N/A") + "\n- Project: " + (aiExtractionResult.extractedData.project || "N/A") + "\n- Timeline: " + (aiExtractionResult.extractedData.timeline || "N/A"),
              createdById: undefined,
              metadata: {
                isAiDetected: true,
                extractionData: aiExtractionResult.extractedData,
                confidence: aiExtractionResult.confidence,
              },
            },
          });
        }

        await tx.whatsAppConversation.update({
          where: { id: conversation.id },
          data: { leadId: newLead.id },
        });

        return { leadId: newLead.id, isExisting: Boolean(existingInTx) };
      });

      leadId = result.leadId;

      logger.info(
        { leadId, phoneNumber, source: leadSource, isExisting: result.isExisting },
        result.isExisting ? "Lead already existed (race condition handled)" : "New lead created from WhatsApp"
      );
    }

    // === RESOLVE MEDIA URL ===
    let resolvedMediaUrl: string | undefined;

    if (mediaMetaId) {
      try {
        const mediaLookup = await axios.get(
          `https://graph.facebook.com/v23.0/${mediaMetaId}`,
          { headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}` } }
        );
        resolvedMediaUrl = mediaLookup.data?.url;
      } catch (mediaErr) {
        logger.error({ err: mediaErr, mediaMetaId }, "Failed to resolve WhatsApp media URL");
      }
    }

    // === STORE MESSAGE ===
    const createdMessage = await prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: "INBOUND",
        message: message || "",
        metaId,
        mediaType: mediaType as any,
        mediaUrl: resolvedMediaUrl,
        mediaMimeType,
      },
    });

    try {
      const normalizedInboundText =
        (message && message.trim()) ||
        (mediaType ? `[${mediaType}]` : "[WhatsApp message]");

      await activityCaptureService.captureActivity({
        organizationId,
        channel: "WHATSAPP",
        source: "META_WHATSAPP",
        externalId: metaId,
        leadId: leadId || conversation.leadId || undefined,
        contactId: existingContact?.id || conversation.contactId || undefined,
        dealId: activeDeal?.id || conversation.dealId || undefined,
        payload: {
          metaMessageId: metaId,
          messageId: createdMessage.id,
          from: phoneNumber,
          to: metaPhoneNumberId,
          direction: "INBOUND",
          text: normalizedInboundText,
          mediaUrl: resolvedMediaUrl || null,
          occurredAt: createdMessage.createdAt,
        },
      });
    } catch (captureErr) {
      logger.warn(
        { err: captureErr, conversationId: conversation.id, metaId },
        "Failed to capture inbound WhatsApp webhook message in ActivityCapture pipeline"
      );
    }

    // === EMIT SOCKET EVENT ===
    getIO().to(`org:${organizationId}`).emit("whatsapp:message", {
      conversationId: conversation.id,
      direction: "INBOUND",
      message: message || "",
      mediaType,
      mediaUrl: resolvedMediaUrl,
      mediaMimeType,
      createdAt: new Date().toISOString(),
    });

    // === UPDATE CONVERSATION METADATA ===
    await prisma.whatsAppConversation.update({
      where: { id: conversation.id },
      data: {
        customerName: customerName ?? conversation.customerName,
      },
    });

    // === NOTIFY VIA COMMUNICATION ADAPTER ===
    try {
      await CommunicationNotificationAdapter.notifyWhatsAppReceived({
        organizationId,
        messageId: createdMessage.id,
        conversationId: conversation.id,
        messagePreview: message || (mediaType ? `[${mediaType}]` : "New message"),
        senderPhone: phoneNumber,
        senderName: customerName || conversation.customerName || undefined,
        assignedToId: conversation.assignedToId || undefined,
      });
    } catch (notifErr) {
      logger.error({ err: notifErr, conversationId: conversation.id }, "Failed to dispatch WhatsApp notification");
    }

    logger.info(
      { conversationId: conversation.id, leadId, phoneNumber },
      "WhatsApp webhook processed successfully"
    );

    return res.status(200).json({
      success: true,
      conversationId: conversation.id,
      leadId,
      dealId: activeDeal?.id,
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && metaId) {
      const duplicateMessage = await prisma.whatsAppMessage.findUnique({ where: { metaId } });
      if (duplicateMessage) {
        return res.status(200).json({ success: true, duplicate: true });
      }
    }
    logger.error({ err }, "WhatsApp webhook processing failed");
    return next(err);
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
whatsappRouter.get("/conversations", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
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
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
        orderBy: {
          updatedAt: "desc",
        },
      });

// Temporarily disabled recent WhatsApp conversation source enrichment:
//     });
//
//     const enrichedConversations = conversations.map((conv) => ({
//       ...conv,
//       source: resolveWhatsAppConversationSource(conv),
//       messages: Array.isArray(conv.messages)
//         ? conv.messages.map((m) => ({
//             ...m,
//             source: resolveWhatsAppMessageSource(m),
//             externalMessageId: extractExternalMessageId(m.metaId),
//           }))
//         : [],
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
  requireAuth,
  async (req, res, next) => {
    try {
      const paramsSchema = z.object({
        id: z.string().min(1),
      });

      const { id } = paramsSchema.parse(req.params);

      const user = req.user!;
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
            assignedTo: {
              select: {
                id: true,
                name: true,
                email: true,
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

// Temporarily disabled recent WhatsApp message source enrichment:
//         ...conversation,
//         source: resolveWhatsAppConversationSource({
//           ...conversation,
//           messages: Array.isArray(conversation.messages)
//             ? [...conversation.messages].reverse()
//             : [],
//         }),
//         messages: Array.isArray(conversation.messages)
//           ? conversation.messages.map((m) => ({
//               ...m,
//               source: resolveWhatsAppMessageSource(m),
//               externalMessageId: extractExternalMessageId(m.metaId),
//             }))
//           : [],
//       };
//
//       return res.status(200).json(enrichedConversation);
      return res.status(200).json(conversation);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /whatsapp/conversations/{id}/assign:
 *   patch:
 *     tags: [WhatsApp]
 *     summary: Assign or unassign a WhatsApp conversation to a user
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               assignedToId:
 *                 type: string
 *                 nullable: true
 *                 description: User ID to assign to, or null to unassign
 *     responses:
 *       200:
 *         description: Conversation assignment updated
 *       404:
 *         description: Conversation not found
 */
whatsappRouter.patch("/conversations/:id/assign", requireAuth, async (req, res, next) => {
  try {
    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);
    const { assignedToId } = assignConversationSchema.parse(req.body);

    const user = req.user!;
    if (!user?.organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.whatsAppConversation.findFirst({
      where: { id, organizationId: user.organizationId },
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    if (assignedToId) {
      const targetUser = await prisma.user.findFirst({
        where: { id: assignedToId, organizationId: user.organizationId },
      });
      if (!targetUser) {
        return res.status(400).json({ success: false, message: "Target user not found in this organization" });
      }
    }

    const updated = await prisma.whatsAppConversation.update({
      where: { id },
      data: { assignedToId },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
      },
    });

    getIO().to(`org:${user.organizationId}`).emit("whatsapp:conversation-assigned", {
      conversationId: updated.id,
      assignedTo: updated.assignedTo,
    });

    return res.status(200).json({ success: true, conversation: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/conversations/{id}/labels:
 *   patch:
 *     tags: [WhatsApp]
 *     summary: Set labels on a conversation
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [labels]
 *             properties:
 *               labels:
 *                 type: array
 *                 items:
 *                   type: string
 *                 maxItems: 20
 *                 example: ["VIP", "Follow-up"]
 *     responses:
 *       200:
 *         description: Labels updated
 *       404:
 *         description: Conversation not found
 */
whatsappRouter.patch("/conversations/:id/labels", requireAuth, async (req, res, next) => {
  try {
    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);
    const { labels } = labelsConversationSchema.parse(req.body);

    const user = req.user!;
    if (!user?.organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.whatsAppConversation.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const uniqueLabels = Array.from(new Set(labels));

    const updated = await prisma.whatsAppConversation.update({
      where: { id },
      data: { labels: uniqueLabels },
    });

    getIO().to(`org:${user.organizationId}`).emit("whatsapp:conversation-labels-updated", {
      conversationId: updated.id,
      labels: updated.labels,
    });

    return res.status(200).json({ success: true, conversation: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/conversations/{id}/pin:
 *   patch:
 *     tags: [WhatsApp]
 *     summary: Pin or unpin a conversation
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [pinned]
 *             properties:
 *               pinned:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Pin state updated
 *       404:
 *         description: Conversation not found
 */
whatsappRouter.patch("/conversations/:id/pin", requireAuth, async (req, res, next) => {
  try {
    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);
    const { pinned } = pinConversationSchema.parse(req.body);

    const user = req.user!;
    if (!user?.organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.whatsAppConversation.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const updated = await prisma.whatsAppConversation.update({
      where: { id },
      data: { pinned },
    });

    getIO().to(`org:${user.organizationId}`).emit("whatsapp:conversation-pinned", {
      conversationId: updated.id,
      pinned: updated.pinned,
    });

    return res.status(200).json({ success: true, conversation: updated });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/conversations/{id}/archive:
 *   patch:
 *     tags: [WhatsApp]
 *     summary: Archive or unarchive a conversation
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [archived]
 *             properties:
 *               archived:
 *                 type: boolean
 *     responses:
 *       200:
 *         description: Archive state updated
 *       404:
 *         description: Conversation not found
 */
whatsappRouter.patch("/conversations/:id/archive", requireAuth, async (req, res, next) => {
  try {
    const paramsSchema = z.object({ id: z.string().min(1) });
    const { id } = paramsSchema.parse(req.params);
    const { archived } = archiveConversationSchema.parse(req.body);

    const user = req.user!;
    if (!user?.organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const existing = await prisma.whatsAppConversation.findFirst({
      where: { id, organizationId: user.organizationId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: "Conversation not found" });
    }

    const updated = await prisma.whatsAppConversation.update({
      where: { id },
      data: { archived },
    });

    getIO().to(`org:${user.organizationId}`).emit("whatsapp:conversation-archived", {
      conversationId: updated.id,
      archived: updated.archived,
    });

    return res.status(200).json({ success: true, conversation: updated });
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /whatsapp/broadcast:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Send a template message to multiple recipients (rate-limited)
 *     description: |
 *       Sends an approved Meta template to up to 1000 recipients. Messages are sent
 *       in small batches with a delay between batches to respect Meta's throughput
 *       limits and protect the phone number's quality rating.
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
 *               - templateName
 *             properties:
 *               to:
 *                 type: array
 *                 items:
 *                   type: string
 *                 minItems: 1
 *                 maxItems: 1000
 *                 example: ["919876543210", "919876543211"]
 *               templateName:
 *                 type: string
 *                 example: promo_template
 *               language:
 *                 type: string
 *                 example: en_US
 *               parameters:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Broadcast completed (may include partial failures)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 total:
 *                   type: number
 *                 sent:
 *                   type: number
 *                 failed:
 *                   type: number
 *                 results:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       to:
 *                         type: string
 *                       success:
 *                         type: boolean
 *                       metaMessageId:
 *                         type: string
 *                       error:
 *                         type: string
 *       400:
 *         description: Validation error
 */
whatsappRouter.post("/broadcast", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    if (!user?.organizationId) {
      return res.status(400).json({ success: false, message: "Organization ID missing" });
    }

    const input = broadcastSchema.parse(req.body);

    const result = await sendBroadcast({
      organizationId: user.organizationId,
      to: input.to,
      templateName: input.templateName,
      language: input.language,
      parameters: input.parameters,
    });

    getIO().to(`org:${user.organizationId}`).emit("whatsapp:broadcast-completed", {
      total: result.total,
      sent: result.sent,
      failed: result.failed,
    });

    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/conversations/{id}/ai-summary:
 *   post:
 *     tags: [WhatsApp AI]
 *     summary: Generate AI conversation summary
 *     description: |
 *       Generates an executive summary of the complete WhatsApp conversation
 *       including discussion overview, customer requirements, key decisions,
 *       pending actions, and follow-up items.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: WhatsApp Conversation ID
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Conversation summary generated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     discussionOverview:
 *                       type: string
 *                       example: Customer requested pricing and product demo.
 *                     summary:
 *                       type: string
 *                       example: Customer is evaluating the CRM and requested a quotation before scheduling a demo.
 *                     currentConversationStage:
 *                       type: string
 *                       example: QUALIFICATION
 *                     keyDecisions:
 *                       type: array
 *                       items:
 *                         type: string
 *                     customerRequirements:
 *                       type: array
 *                       items:
 *                         type: string
 *                     pendingActions:
 *                       type: array
 *                       items:
 *                         type: string
 *                     followUpItems:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           item:
 *                             type: string
 *                             example: Send quotation
 *                           priority:
 *                             type: string
 *                             example: HIGH
 *       400:
 *         description: Invalid conversation or conversation has no messages
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Conversation not found
 *       500:
 *         description: Unable to generate AI conversation summary
 */
whatsappRouter.post(
  "/conversations/:id/ai-summary",
  requireAuth,
  async (req, res, next) => {
    try {
      const { id } = conversationIdSchema.parse(req.params);

      const conversation = await prisma.whatsAppConversation.findFirst({
        where: {
          id,
          organizationId: req.user!.organizationId!,
        },
        include: {
          messages: {
            orderBy: {
              createdAt: "asc",
            },
          },
          lead: {
            select: {
              id: true,
              name: true,
              status: true,
              phone: true,
              email: true,
              company: true,
            },
          },
          contact: true,
        },
      });

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: "Conversation not found",
        });
      }

      if (!conversation.messages.length) {
        return res.status(400).json({
          success: false,
          message: "Conversation has no messages",
        });
      }

      const history = conversation.messages
        .map(
          (m) =>
            `${m.direction === "INBOUND" ? "Customer" : "Agent"}: ${m.message || "[Media]"
            }`
        )
        .join("\n");

      const optimizedHistory =
        history.length > 18000
          ? history.slice(history.length - 18000)
          : history;

      const clientName =
        conversation.customerName ||
        conversation.lead?.name ||
        conversation.contact?.name ||
        conversation.phoneNumber;

      const result =
        await whatsAppAiService.generateConversationSummary(
          optimizedHistory,
          clientName
        );

      if (!result) {
        return res.status(500).json({
          success: false,
          message: "Unable to generate conversation summary",
        });
      }

      return res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /whatsapp/conversations/{id}/ai-sentiment:
 *   post:
 *     tags: [WhatsApp AI]
 *     summary: Analyze customer sentiment
 *     description: |
 *       Performs AI-powered sentiment analysis on the complete WhatsApp
 *       conversation and returns overall sentiment, confidence score,
 *       business risk level, customer intent, urgency, and recommended next action.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: WhatsApp Conversation ID
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Sentiment analysis completed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     overallSentiment:
 *                       type: string
 *                       enum:
 *                         - POSITIVE
 *                         - NEUTRAL
 *                         - NEGATIVE
 *                       example: POSITIVE
 *                     confidence:
 *                       type: number
 *                       format: float
 *                       example: 0.94
 *                     riskLevel:
 *                       type: string
 *                       enum:
 *                         - LOW
 *                         - MEDIUM
 *                         - HIGH
 *                       example: LOW
 *                     intentLevel:
 *                       type: string
 *                       enum:
 *                         - HIGH
 *                         - MEDIUM
 *                         - LOW
 *                       example: HIGH
 *                     urgency:
 *                       type: string
 *                       enum:
 *                         - LOW
 *                         - MEDIUM
 *                         - HIGH
 *                         - CRITICAL
 *                       example: MEDIUM
 *                     keyReasons:
 *                       type: array
 *                       items:
 *                         type: string
 *                       example:
 *                         - Customer requested pricing.
 *                         - Customer asked for a product demo.
 *                     recommendedNextAction:
 *                       type: string
 *                       example: Share pricing details and schedule a demo meeting.
 *       400:
 *         description: Invalid conversation or conversation has no messages
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Conversation not found
 *       500:
 *         description: Unable to analyze conversation sentiment
 */
whatsappRouter.post(
  "/conversations/:id/ai-sentiment",
  requireAuth,
  async (req, res, next) => {
    try {
      const { id } = conversationIdSchema.parse(req.params);

      const conversation = await prisma.whatsAppConversation.findFirst({
        where: {
          id,
          organizationId: req.user!.organizationId!,
        },
        include: {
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
          message: "Conversation not found",
        });
      }

      if (!conversation.messages.length) {
        return res.status(400).json({
          success: false,
          message: "Conversation has no messages",
        });
      }

      const history = conversation.messages
        .map(
          (m) =>
            `${m.direction === "INBOUND" ? "Customer" : "Agent"}: ${m.message || "[Media]"
            }`
        )
        .join("\n");

      const optimizedHistory =
        history.length > 18000
          ? history.slice(history.length - 18000)
          : history;

      const result =
        await whatsAppAiService.analyzeSentiment(
          optimizedHistory
        );

      if (!result) {
        return res.status(500).json({
          success: false,
          message: "Unable to analyze sentiment",
        });
      }

      return res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /whatsapp/conversations/{id}/ai-suggestions:
 *   post:
 *     tags: [WhatsApp AI]
 *     summary: Generate AI reply suggestions for a WhatsApp conversation
 *     description: |
 *       Generates 2–5 context-aware reply suggestions using the complete
 *       conversation history. Suggestions consider conversation context,
 *       customer intent, previous responses, and conversation stage.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: WhatsApp Conversation ID
 *         schema:
 *           type: string
 *           format: uuid
 *     responses:
 *       200:
 *         description: Reply suggestions generated successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *                   properties:
 *                     suggestions:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           tone:
 *                             type: string
 *                             example: Professional
 *                           text:
 *                             type: string
 *                             example: Thank you for your interest. I'd be happy to share more details.
 *                           confidence:
 *                             type: number
 *                             format: float
 *                             example: 0.96
 *                     metadata:
 *                       type: object
 *                       properties:
 *                         conversationStage:
 *                           type: string
 *                           example: QUALIFICATION
 *                         customerIntent:
 *                           type: string
 *                           example: PRICE_ENQUIRY
 *                         reasoning:
 *                           type: string
 *                           example: Customer is interested in pricing and requested more details.
 *       400:
 *         description: Invalid conversation or conversation has no messages
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Conversation not found
 *       500:
 *         description: Unable to generate AI reply suggestions
 */
whatsappRouter.post(
  "/conversations/:id/ai-suggestions",
  requireAuth,
  async (req, res, next) => {
    try {
      const { id } = conversationIdSchema.parse(req.params);

      const conversation = await prisma.whatsAppConversation.findFirst({
        where: {
          id,
          organizationId: req.user!.organizationId!,
        },
        include: {
          messages: {
            orderBy: {
              createdAt: "asc",
            },
          },
          lead: {
            select: {
              id: true,
              name: true,
              status: true,
              phone: true,
              email: true,
              company: true,
            },
          },
        },
      });

      if (!conversation) {
        return res.status(404).json({
          success: false,
          message: "Conversation not found",
        });
      }

      if (!conversation.messages.length) {
        return res.status(400).json({
          success: false,
          message: "Conversation has no messages",
        });
      }

      const history = conversation.messages
        .map(
          (m) =>
            `${m.direction === "INBOUND" ? "Customer" : "Agent"}: ${m.message || "[Media]"
            }`
        )
        .join("\n");

      const optimizedHistory =
        history.length > 18000
          ? history.slice(history.length - 18000)
          : history;

      const lastCustomerMessage =
        [...conversation.messages]
          .reverse()
          .find((m) => m.direction === "INBOUND");

      const leadContext = conversation.lead
        ? `Lead Name: ${conversation.lead.name}
Status: ${conversation.lead.status}
Phone: ${conversation.phoneNumber}`
        : `Phone: ${conversation.phoneNumber}`;

      const result =
        await whatsAppAiService.generateReplySuggestions(
          optimizedHistory,
          lastCustomerMessage?.message || "",
          leadContext
        );

      if (!result) {
        return res.status(500).json({
          success: false,
          message: "Unable to generate reply suggestions",
        });
      }

      return res.json({
        success: true,
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }
);

/**
 * @openapi
 * /whatsapp/status:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Check WhatsApp Cloud API connection status
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Connection status (connected true/false)
 */
whatsappRouter.get("/status", requireAuth, async (req, res, next) => {
  try {
    // const resolved = await metaWhatsAppService.resolveOrganizationCredentials(req.user?.organizationId);
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

    if (!phoneNumberId || !accessToken) {
      return res.status(200).json({
        connected: false,
        reason: "WhatsApp is not configured on this environment.",
      });
    }

    const response = await axios.get(
      `https://graph.facebook.com/v23.0/${phoneNumberId}`,
      {
        params: {
          fields:
            "verified_name,code_verification_status,quality_rating,platform_type,throughput,display_phone_number",
        },
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    return res.status(200).json({
      connected: true,
      phoneNumberId,
      displayPhoneNumber: response.data.display_phone_number,
      verifiedName: response.data.verified_name,
      codeVerificationStatus: response.data.code_verification_status,
      qualityRating: response.data.quality_rating,
      platformType: response.data.platform_type,
      throughput: response.data.throughput,
    });
  } catch (err: any) {
    console.error(
      "WhatsApp status check failed:",
      err?.response?.data || err.message
    );
    return res.status(200).json({
      connected: false,
      reason: "Unable to reach WhatsApp Cloud API. Check credentials or network.",
    });
  }
});

// Temporarily disabled recent WhatsApp diagnostics, account, phone-numbers, webhook subscription & Coexistence sync routes:
// /**
//  * @openapi
//  * /whatsapp/diagnostics:
//  *   get:
//  *     tags: [WhatsApp]
//  *     summary: Run non-sensitive connection, webhook, template, and database diagnostics for Meta WhatsApp Cloud API
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: Diagnostic report
//  */
// whatsappRouter.get("/diagnostics", requireAuth, async (req, res, next) => {
//   try {
//     const organizationId = req.user?.organizationId;
//     if (!organizationId) {
//       return res.status(400).json({
//         success: false,
//         message: "Organization ID missing",
//       });
//     }
//
//     const report = await metaWhatsAppService.runDiagnostics(organizationId);
//     return res.status(200).json({
//       success: true,
//       data: report,
//     });
//   } catch (err) {
//     return next(err);
//   }
// });
//
// /**
//  * @openapi
//  * /whatsapp/account:
//  *   get:
//  *     tags: [WhatsApp]
//  *     summary: Retrieve WhatsApp Business Account (WABA) overview, phone numbers, and subscribed webhook apps
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: WABA and phone number details
//  */
// whatsappRouter.get("/account", requireAuth, async (req, res, next) => {
//   try {
//     if (!req.user?.organizationId) {
//       return res.status(400).json({
//         success: false,
//         message: "Organization ID missing",
//       });
//     }
//
//     const overview = await metaWhatsAppService.getAccountOverview(
//       req.user.organizationId
//     );
//     return res.status(200).json({
//       success: true,
//       data: overview,
//     });
//   } catch (err) {
//     return next(err);
//   }
// });
//
// /**
//  * @openapi
//  * /whatsapp/phone-numbers:
//  *   get:
//  *     tags: [WhatsApp]
//  *     summary: List WhatsApp phone numbers from Meta Graph API
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: List of WhatsApp phone numbers
//  */
// whatsappRouter.get("/phone-numbers", requireAuth, async (req, res, next) => {
//   try {
//     if (!req.user?.organizationId) {
//       return res.status(400).json({
//         success: false,
//         message: "Organization ID missing",
//       });
//     }
//
//     const phoneNumbers = await metaWhatsAppService.listPhoneNumbers(
//       undefined,
//       req.user.organizationId
//     );
//     return res.status(200).json({
//       success: true,
//       data: phoneNumbers,
//     });
//   } catch (err) {
//     return next(err);
//   }
// });
//
// /**
//  * @openapi
//  * /whatsapp/account/subscribe-webhook:
//  *   post:
//  *     tags: [WhatsApp]
//  *     summary: Subscribe the Meta App to receive webhooks for the configured WhatsApp Business Account (WABA)
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: App subscribed to WABA webhooks
//  */
// whatsappRouter.post(
//   "/account/subscribe-webhook",
//   requireAuth,
//   async (req, res, next) => {
//     try {
//       if (!req.user?.organizationId) {
//         return res.status(400).json({
//           success: false,
//           message: "Organization ID missing",
//         });
//       }
//
//       const wabaId =
//         typeof req.body?.businessAccountId === "string"
//           ? req.body.businessAccountId.trim()
//           : undefined;
//       const result = await metaWhatsAppService.subscribeAppToWaba(
//         wabaId,
//         req.user.organizationId
//       );
//       return res.status(200).json({
//         success: true,
//         data: result,
//       });
//     } catch (err) {
//       return next(err);
//     }
//   }
// );
//
// /**
//  * @openapi
//  * /whatsapp/coexistence/sync:
//  *   post:
//  *     tags: [WhatsApp]
//  *     summary: Trigger official Meta WhatsApp Business App Coexistence history or contact state synchronization (smb_app_data)
//  *     security:
//  *       - bearerAuth: []
//  *     requestBody:
//  *       required: false
//  *       content:
//  *         application/json:
//  *           schema:
//  *             type: object
//  *             properties:
//  *               syncType:
//  *                 type: string
//  *                 enum: [history, smb_app_state_sync]
//  *               phoneNumberId:
//  *                 type: string
//  *     responses:
//  *       200:
//  *         description: Coexistence sync initiated on Meta Graph API
//  */
// whatsappRouter.post("/coexistence/sync", requireAuth, async (req, res, next) => {
//   try {
//     if (!req.user?.organizationId) {
//       return res.status(400).json({
//         success: false,
//         message: "Organization ID missing",
//       });
//     }
//
//     const input = coexistenceSyncSchema.parse(req.body ?? {});
//     const result = await metaWhatsAppService.requestCoexistenceSync(
//       input.syncType,
//       input.phoneNumberId,
//       undefined,
//       req.user.organizationId
//     );
//
//     return res.status(200).json({
//       success: true,
//       data: result,
//     });
//   } catch (err) {
//     return next(err);
//   }
// });

/**
 * @openapi
 * /whatsapp/profile:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Get WhatsApp Business profile
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Business profile fields
 *       503:
 *         description: WhatsApp not configured
 */
whatsappRouter.get("/profile", requireAuth, async (req, res, next) => {
  try {
    // const resolved = await metaWhatsAppService.resolveOrganizationCredentials(req.user?.organizationId);
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

    if (!phoneNumberId || !accessToken) {
      return res.status(503).json({
        error: "WhatsApp is not configured on this environment.",
      });
    }

    const response = await axios.get(
      `https://graph.facebook.com/v23.0/${phoneNumberId}/whatsapp_business_profile`,
      {
        params: {
          fields:
            "about,address,description,email,profile_picture_url,websites,vertical",
        },
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    const profile = response.data?.data?.[0] ?? {};
    return res.status(200).json(profile);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/profile:
 *   patch:
 *     tags: [WhatsApp]
 *     summary: Update WhatsApp Business profile
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               about:
 *                 type: string
 *               address:
 *                 type: string
 *               description:
 *                 type: string
 *               email:
 *                 type: string
 *               vertical:
 *                 type: string
 *               websites:
 *                 type: array
 *                 items:
 *                   type: string
 *     responses:
 *       200:
 *         description: Profile updated successfully
 *       503:
 *         description: WhatsApp not configured
 */
whatsappRouter.patch("/profile", requireAuth, async (req, res, next) => {
  try {
    // const resolved = await metaWhatsAppService.resolveOrganizationCredentials(req.user?.organizationId);
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

    if (!phoneNumberId || !accessToken) {
      return res.status(503).json({
        error: "WhatsApp is not configured on this environment.",
      });
    }

    const input = businessProfileUpdateSchema.parse(req.body);

    await axios.post(
      `https://graph.facebook.com/v23.0/${phoneNumberId}/whatsapp_business_profile`,
      {
        messaging_product: "whatsapp",
        ...input,
      },
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    return res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /whatsapp/media:
 *   post:
 *     tags: [WhatsApp]
 *     summary: Upload media to WhatsApp Cloud API
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Returns the Meta mediaId to reference in later sends
 *       400:
 *         description: Missing file
 *       503:
 *         description: WhatsApp not configured
 */
whatsappRouter.post(
  "/media",
  requireAuth,
  mediaUpload.single("file"),
  async (req, res, next) => {
    try {
      // const resolved = await metaWhatsAppService.resolveOrganizationCredentials(req.user?.organizationId);
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

      if (!phoneNumberId || !accessToken) {
        return res.status(503).json({
          error: "WhatsApp is not configured on this environment.",
        });
      }

      if (!req.file) {
        return res.status(400).json({
          error: "A 'file' field is required (multipart/form-data).",
        });
      }

      const form = new FormData();
      form.append("messaging_product", "whatsapp");
      form.append("file", req.file.buffer, {
        filename: req.file.originalname,
        contentType: req.file.mimetype,
      });

      const response = await axios.post(
        `https://graph.facebook.com/v23.0/${phoneNumberId}/media`,
        form,
        {
          headers: {
            ...form.getHeaders(),
            Authorization: `Bearer ${accessToken}`,
          },
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
        }
      );

      return res.status(201).json({
        mediaId: response.data.id,
      });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * @openapi
 * /whatsapp/media/{mediaId}:
 *   get:
 *     tags: [WhatsApp]
 *     summary: Download media by Meta media ID
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: mediaId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Raw media bytes with correct Content-Type
 *       404:
 *         description: Media not found or expired
 *       503:
 *         description: WhatsApp not configured
 */
whatsappRouter.get("/media/:mediaId", requireAuth, async (req, res, next) => {
  try {
    // const resolved = await metaWhatsAppService.resolveOrganizationCredentials(req.user?.organizationId);
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;

    if (!accessToken) {
      return res.status(503).json({
        error: "WhatsApp is not configured on this environment.",
      });
    }

    const { mediaId } = req.params;

    const metaLookup = await axios.get(
      `https://graph.facebook.com/v23.0/${mediaId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    const mediaUrl = metaLookup.data?.url;
    const mimeType = metaLookup.data?.mime_type;

    if (!mediaUrl) {
      return res.status(404).json({ error: "Media not found or expired." });
    }

    const mediaResponse = await axios.get(mediaUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      responseType: "arraybuffer",
    });

    res.setHeader("Content-Type", mimeType || "application/octet-stream");
    return res.status(200).send(Buffer.from(mediaResponse.data));
  } catch (err) {
    next(err);
  }
});

// Temporarily disabled recent POST /whatsapp/conversations/:id/extract-lead route:
// /**
//  * @openapi
//  * /whatsapp/conversations/{id}/extract-lead:
//  *   post:
//  *     tags: [WhatsApp AI]
//  *     summary: Extract and link CRM Lead details from a WhatsApp conversation using AI
//  *     security:
//  *       - bearerAuth: []
//  *     responses:
//  *       200:
//  *         description: Lead extracted and linked
//  */
// whatsappRouter.post(
//   "/conversations/:id/extract-lead",
//   requireAuth,
//   async (req, res, next) => {
//     try {
//       const { id } = conversationIdSchema.parse(req.params);
//       const organizationId = req.user?.organizationId;
//       if (!organizationId) {
//         return next(AppError.badRequest("Organization ID missing"));
//       }
//
//       const conversation = await prisma.whatsAppConversation.findFirst({
//         where: {
//           id,
//           organizationId,
//         },
//         include: {
//           messages: {
//             orderBy: { createdAt: "asc" },
//           },
//           lead: true,
//         },
//       });
//
//       if (!conversation) {
//         return res.status(404).json({
//           success: false,
//           message: "Conversation not found",
//         });
//       }
//
//       if (!conversation.messages.length) {
//         return res.status(400).json({
//           success: false,
//           message: "Conversation has no messages",
//         });
//       }
//
//       const inboundMessages = conversation.messages
//         .filter((m) => m.direction === "INBOUND" && m.message)
//         .map((m) => m.message)
//         .join("\n");
//
//       const transcriptText =
//         inboundMessages ||
//         conversation.messages.map((m) => m.message).join("\n");
//
//       const extraction =
//         await whatsappLeadExtractionService.extractLeadFromMessage(
//           transcriptText.slice(-8000),
//           conversation.phoneNumber
//         );
//
//       let lead = conversation.lead;
//       if (!lead) {
//         lead = await prisma.lead.findFirst({
//           where: {
//             organizationId,
//             phone: conversation.phoneNumber,
//           },
//         });
//       }
//
//       if (!lead && extraction?.isPotentialLead) {
//         lead = await prisma.lead.create({
//           data: {
//             organizationId,
//             name:
//               extraction.extractedData.name ||
//               conversation.customerName ||
//               conversation.phoneNumber,
//             phone: conversation.phoneNumber,
//             email: null,
//             company: null,
//             source: "WHATSAPP",
//             status: "NEW",
//             city: extraction.extractedData.city || null,
//             budget: extraction.extractedData.budget || null,
//           },
//         });
//       }
//
//       if (lead && conversation.leadId !== lead.id) {
//         await prisma.whatsAppConversation.update({
//           where: { id: conversation.id },
//           data: { leadId: lead.id },
//         });
//       }
//
//       return res.status(200).json({
//         success: true,
//         data: {
//           conversationId: conversation.id,
//           source: resolveWhatsAppConversationSource(conversation),
//           leadId: lead?.id ?? null,
//           extraction,
//         },
//       });
//     } catch (err) {
//       return next(err);
//     }
//   }
// );
