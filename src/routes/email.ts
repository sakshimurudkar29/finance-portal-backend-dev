import express from "express";
import { prisma } from "../lib/prisma";
import { sendEmail } from "../services/emailService";
import { z } from "zod";
import { replaceVariables } from "../lib/template";
import { buildActivity } from "../lib/activityLogger";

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

const bulkEmailSchema = z.object({
  emails: z.array(z.string().email()).min(1),
  subject: z.string().min(1),
  body: z.string().min(1),
  templateId: z.string().optional().nullable(),
  leadId: z.string().optional().nullable(),
  dealId: z.string().optional().nullable(),
  contactId: z.string().optional().nullable(),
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

    const entityType = input.leadId ? "LEAD" : input.dealId ? "DEAL" : input.contactId ? "CONTACT" : null;
    const entityId = input.leadId ?? input.dealId ?? input.contactId ?? null;

    if (entityType && entityId) {
      try {
        await prisma.activity.create({
          data: buildActivity({
            organizationId,
            entityType,
            entityId,
            type: "EMAIL_SENT",
            message: `Email sent: ${subject}`,
            userId: user.userId,
          }),
        });
      } catch (e) {
        console.error("Activity log failed:", e);
      }
    }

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
 * /email/send-bulk:
 *   post:
 *     tags: [Email]
 *     summary: Send bulk emails
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - emails
 *               - subject
 *               - body
 *             properties:
 *               emails:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: email
 *               subject:
 *                 type: string
 *               body:
 *                 type: string
 *               templateId:
 *                 type: string
 *                 nullable: true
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
 *       200:
 *         description: Bulk emails sent
 */
emailRouter.post("/send-bulk", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const input = bulkEmailSchema.parse(req.body);

    const results = [];

    for (const email of input.emails) {
      try {
        const result = await sendEmail({
          to: email,
          subject: input.subject,
          body: input.body,
        });

        await prisma.email.create({
          data: {
            organizationId,
            to: email,
            subject: input.subject,
            body: input.body,
            templateId: input.templateId ?? null,
            leadId: input.leadId ?? null,
            dealId: input.dealId ?? null,
            contactId: input.contactId ?? null,
            sentById: user.userId ?? null,
            providerMessageId: result.data?.id ?? null,
            status: "SENT",
          },
        });

        results.push({
          email,
          status: "SENT",
        });
      } catch (error) {
        results.push({
          email,
          status: "FAILED",
        });
      }
    }

    return res.status(200).json({
      success: true,
      total: input.emails.length,
      results,
    });
  } catch (error) {
    next(error);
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