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