import express from "express";
import { prisma } from "../lib/prisma";
import { sendEmail } from "../services/emailService";
import { z } from "zod";
import { replaceVariables } from "../lib/template";

export const emailRouter = express.Router();


const sendEmailSchema = z.object({
  to: z.string().email(),
  subject: z.string().optional(),
  body: z.string().optional(),
  templateId: z.string().optional(),
  variables: z.record(z.string()).optional(),
  leadId: z.string().optional(),
  dealId: z.string().optional(),
  contactId: z.string().optional(),
});


/**
 * @openapi
 * /email/send:
 *   post:
 *     tags: [Email]
 *     summary: Send email and store email log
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
 *                 format: email
 *               subject:
 *                 type: string
 *               body:
 *                 type: string
 *               templateId:
 *                 type: string
 *                 nullable: true
 *               variables:
 *                 type: object
 *                 additionalProperties:
 *                   type: string
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               dealId:
 *                 type: string
 *                 nullable: true
 *               contactId:
 *                 type: string
 *                 nullable: true
 *     responses:
 *       201:
 *         description: Email sent successfully
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       404:
 *         description: Template not found
 */

emailRouter.post("/send", async (req, res, next) => {
  try {
    const user = req.user as any;
    const organizationId = user.organizationId!;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const input = sendEmailSchema.parse(req.body);

    let subject = input.subject;
    let body = input.body;

    if (input.templateId) {
      const template = await prisma.emailTemplate.findFirst({
        where: {
          id: input.templateId,
          organizationId,
        },
      });

      if (!template) {
        return res.status(404).json({
          error: "Template not found",
        });
      }

      subject = replaceVariables(
        template.subject,
        input.variables || {}
      );

      body = replaceVariables(
        template.body,
        input.variables || {}
      );
    }

    if (!subject || !body) {
      return res.status(400).json({
        error:
          "subject and body are required when templateId is not provided",
      });
    }

    const result = await sendEmail({
      to: input.to,
      subject,
      body,
    });

    const email = await prisma.email.create({
      data: {
        organizationId,

        to: input.to,
        subject,
        body,

        templateId: input.templateId ?? null,

        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        contactId: input.contactId ?? null,

        sentById: user.userId ?? null,

        providerMessageId: result.data?.id ?? null,
        status: "SENT",
      },
    });

    //ADDED: ACTIVITY LOGGING  
    const entityType = input.contactId
      ? "CONTACT"
      : input.leadId
      ? "LEAD"
      : input.dealId
      ? "DEAL"
      : null;

    const entityId =
      input.contactId || input.leadId || input.dealId;

    if (entityType && entityId) {
      await prisma.activity.create({
        data: {
          organizationId,
          entityType,
          entityId,
          type: "EMAIL_SENT",
          message: `Email sent: ${subject}`,
          metadata: {
            emailId: email.id,
            subject,
            to: input.to,
          },
          createdById: user.userId, 
        },
      });
    }
    return res.status(201).json(email);
  } catch (err) {
    //console.error(" EMAIL ERROR:", err); 
    next(err);
  }
});


/**
 * @openapi
 * /email/get-emails:
 *   get:
 *     tags: [Email]
 *     summary: Get all email logs
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of emails
 *       401:
 *         description: Unauthorized
 */

emailRouter.get("/get-emails", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const emails = await prisma.email.findMany({
      where: {
        organizationId,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(emails);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /email/sync:
 *   post:
 *     tags: [Email]
 *     summary: Sync inbox emails (stub for future IMAP integration)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Sync triggered successfully
 */

emailRouter.post("/sync", async (_req, res) => {
  return res.status(200).json({
    success: true,
    message: "Email sync stub created. IMAP integration pending."
  });
});

emailRouter.post("/webhook", async (req, res, next) => {
  try {
    const user = req.user as any;
    const payload = req.body;

    await prisma.email.create({
      data: {
        organizationId: user.organizationId,
        to: payload.to,
        subject: payload.subject,
        body: payload.body,
        providerMessageId: payload.messageId ?? null,
        status: "SENT",
      },
    });

    return res.json({
      success: true,
    });
  } catch (error) {
    next(error);
  }
});