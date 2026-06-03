import express from "express";
import { prisma } from "../lib/prisma";
import { sendEmail } from "../services/emailService";
import { z } from "zod";

export const emailRouter = express.Router();


export const sendEmailSchema = z.object({
  to: z.string().email(),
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
 *               - subject
 *               - body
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
 */

emailRouter.post("/send", async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const input = sendEmailSchema.parse(req.body);

    const result = await sendEmail({
      to: input.to,
      subject: input.subject,
      body: input.body,
    });

    const email = await prisma.email.create({
      data: {
        organizationId,

        to: input.to,
        subject: input.subject,
        body: input.body,

        templateId: input.templateId ?? null,

        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        contactId: input.contactId ?? null,

        providerMessageId: result.data?.id ?? null,
        status: "SENT",
      },
    });

    return res.status(201).json(email);
  } catch (err) {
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