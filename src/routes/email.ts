import express from "express";
import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { sendEmail } from "../services/emailService";
import { z } from "zod";
import { replaceVariables } from "../lib/template";
import { buildActivity } from "../lib/activityLogger";
import { requireAuth } from "../middleware/auth";
import {
  encodeOAuthState,
  decodeOAuthState,
  getGoogleAuthUrl,
  exchangeCodeForTokens,
} from "../services/googleOAuth";
import { syncGmailFolder } from "../services/gmailSync.service";
import { emailAiService, EmailThreadNotFoundError } from "../services/ai/emailAi.service";
import { AppError, ErrorCode } from "../shared/error";
import { logger } from "../shared/logger";

export const emailRouter = express.Router();

// ARCHIVE is a local mailbox state. Gmail sync only accepts Gmail's concrete
// system folders, while list/move operations also support ARCHIVE.
const MAILBOX_FOLDERS = ["INBOX", "SENT", "DRAFTS", "TRASH", "ARCHIVE"] as const;
const SYNCABLE_FOLDERS = ["INBOX", "SENT", "DRAFTS", "TRASH"] as const;

const attachmentSchema = z.object({
  id: z.string().optional(),
  filename: z.string(),
  url: z.string().optional(),
  content: z.string().optional(),
});

const sendEmailSchema = z.object({
  to: z.string().email(),
  cc: z.array(z.string().email()).optional(),
  bcc: z.array(z.string().email()).optional(),
  subject: z.string().optional(),
  body: z.string().optional(),
  templateId: z.string().optional(),
  variables: z.record(z.string()).optional(),
  leadId: z.string().optional(),
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  attachments: z.array(attachmentSchema).optional(),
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
 *               cc:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: email
 *               bcc:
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
 *               attachments:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     filename:
 *                       type: string
 *                     url:
 *                       type: string
 *                     content:
 *                       type: string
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
emailRouter.post("/send", requireAuth, async (req, res, next) => {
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

      subject = replaceVariables(template.subject, input.variables || {});
      body = replaceVariables(template.body, input.variables || {});
    }

    if (!subject || !body) {
      return res.status(400).json({
        error:
          "subject and body are required when templateId is not provided",
      });
    }

    const attachments = input.attachments?.map((attachment) => ({
      ...attachment,
      id: attachment.id ?? randomUUID(),
    }));

    const result = await sendEmail({
      to: input.to,
      cc: input.cc,
      bcc: input.bcc,
      subject,
      body,
      attachments,
    });

    const email = await prisma.email.create({
      data: {
        organizationId,

        to: input.to,
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject,
        body,
        attachments: attachments ?? undefined,

        templateId: input.templateId ?? null,

        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        contactId: input.contactId ?? null,

        sentById: user.userId ?? null,

        providerMessageId: result.data?.id ?? null,
        status: "SENT",
        folder: "SENT",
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

    const entityId = input.contactId || input.leadId || input.dealId;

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
emailRouter.post("/send-bulk", requireAuth, async (req, res, next) => {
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
            folder: "SENT",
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
 *     summary: Get email logs, optionally filtered by folder
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: folder
 *         required: false
 *         schema:
 *           type: string
 *           enum: [inbox, sent, drafts, trash, archive]
 *         description: Filter emails by folder (case-insensitive)
 *     responses:
 *       200:
 *         description: List of emails
 *       400:
 *         description: Invalid folder value
 *       401:
 *         description: Unauthorized
 */
emailRouter.get("/get-emails", requireAuth, async (req, res, next) => {
  try {
    const user = req.user!;
    const organizationId = user.organizationId!;

    const folderParam = req.query.folder;

    let folder: string | undefined;
    if (typeof folderParam === "string" && folderParam.length > 0) {
      const normalized = folderParam.toUpperCase();
      if (!MAILBOX_FOLDERS.includes(normalized as any)) {
        return res.status(400).json({
          error: `Invalid folder. Must be one of: ${MAILBOX_FOLDERS.join(
            ", "
          ).toLowerCase()}`,
        });
      }
      folder = normalized;
    }

    const emails = await prisma.email.findMany({
      where: {
        organizationId,
        ...(folder ? { folder } : {}),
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
 *     summary: Sync Gmail messages for the current user's connected account
 *     description: |
 *       Fetches recent messages from the user's connected Gmail account for the given
 *       folder, stores them as Email records, and auto-links each message to a
 *       Lead/Contact/Deal when the sender or recipient address matches an existing record.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               folder:
 *                 type: string
 *                 enum: [INBOX, SENT, DRAFTS, TRASH]
 *                 default: INBOX
 *               maxResults:
 *                 type: integer
 *                 default: 20
 *     responses:
 *       200:
 *         description: Sync completed
 *       400:
 *         description: No connected Gmail account, or invalid folder
 */
emailRouter.post("/sync", requireAuth, async (req, res, next) => {
  try {
    const user = req.user as any;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const folder = (req.body?.folder ?? "INBOX").toUpperCase();
    const maxResults = req.body?.maxResults ?? 20;

    if (!SYNCABLE_FOLDERS.includes(folder)) {
      return res.status(400).json({
        error: `Invalid folder. Must be one of: ${SYNCABLE_FOLDERS.join(", ").toLowerCase()}`,
      });
    }

    const result = await syncGmailFolder(organizationId, user.userId, folder as any, maxResults);

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (err: any) {
    if (err.message?.includes("No connected Gmail account")) {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  }
});

const mailboxFolderSchema = z.enum(MAILBOX_FOLDERS);
const emailIdSchema = z.object({ emailId: z.string().min(1) });

async function findOrganizationEmail(emailId: string, organizationId: string) {
  return prisma.email.findFirst({ where: { id: emailId, organizationId } });
}

function requireOrganizationId(organizationId?: string | null) {
  if (!organizationId) throw AppError.badRequest("Organization ID missing");
  return organizationId;
}

/** @openapi
 * /email/search:
 *   get:
 *     tags: [Email]
 *     summary: Search organization emails
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: query, name: q, required: true, schema: { type: string } }]
 *     responses: { 200: { description: Matching emails } }
 */
emailRouter.get("/search", requireAuth, async (req, res, next) => {
  try {
    const organizationId = requireOrganizationId(req.user!.organizationId);
    const q = z.string().trim().min(1).parse(req.query.q);
    const emails = await prisma.email.findMany({ where: { organizationId, OR: [{ to: { contains: q, mode: "insensitive" } }, { subject: { contains: q, mode: "insensitive" } }, { body: { contains: q, mode: "insensitive" } }] }, orderBy: { createdAt: "desc" } });
    return res.json({ data: emails });
  } catch (err) { return next(err); }
});

/** @openapi
 * /email/thread/{threadId}:
 *   get:
 *     tags: [Email]
 *     summary: Get emails in a Gmail thread
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: threadId, required: true, schema: { type: string } }]
 *     responses: { 200: { description: Thread emails } }
 */
emailRouter.get("/thread/:threadId", requireAuth, async (req, res, next) => {
  try {
    const organizationId = requireOrganizationId(req.user!.organizationId);
    const data = await prisma.email.findMany({ where: { organizationId, gmailThreadId: req.params.threadId }, orderBy: { createdAt: "asc" } });
    return res.json({ data });
  } catch (err) { return next(err); }
});

/** @openapi
 * /email/sync/folder:
 *   post:
 *     tags: [Email]
 *     summary: Sync a Gmail folder
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [folder]
 *             properties:
 *               folder: { type: string, enum: [INBOX, SENT, DRAFTS, TRASH] }
 *               maxResults: { type: integer, default: 20 }
 *     responses:
 *       200: { description: Folder sync completed }
 */
emailRouter.post("/sync/folder", requireAuth, async (req, res, next) => {
  try {
    const organizationId = requireOrganizationId(req.user!.organizationId);
    const input = z.object({ folder: z.enum(SYNCABLE_FOLDERS), maxResults: z.number().int().min(1).max(100).default(20) }).parse(req.body);
    return res.json({ success: true, ...(await syncGmailFolder(organizationId, req.user!.userId, input.folder, input.maxResults)) });
  } catch (err) { return next(err); }
});

/** @openapi
 * /email/attachments/{attachmentId}:
 *   get:
 *     tags: [Email]
 *     summary: Get an email attachment by attachment ID
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: attachmentId, required: true, schema: { type: string } }]
 *     responses: { 200: { description: Attachment found }, 404: { description: Attachment not found } }
 */
emailRouter.get("/attachments/:attachmentId", requireAuth, async (req, res, next) => {
  try {
    const organizationId = requireOrganizationId(req.user!.organizationId);
    const emails = await prisma.email.findMany({ where: { organizationId }, select: { id: true, attachments: true } });
    for (const email of emails) {
      const attachments = Array.isArray(email.attachments) ? email.attachments as Array<Record<string, unknown>> : [];
      const attachment = attachments.find((item) => item.id === req.params.attachmentId);
      if (attachment) return res.json({ emailId: email.id, ...attachment });
    }
    return next(AppError.notFound("Attachment not found"));
  } catch (err) { return next(err); }
});

/** @openapi
 * /email/{emailId}:
 *   get: { tags: [Email], summary: Get an email, security: [{ bearerAuth: [] }], parameters: [{ in: path, name: emailId, required: true, schema: { type: string } }], responses: { 200: { description: Email found }, 404: { description: Email not found } } }
 *   delete: { tags: [Email], summary: Delete an email, security: [{ bearerAuth: [] }], parameters: [{ in: path, name: emailId, required: true, schema: { type: string } }], responses: { 200: { description: Email deleted }, 404: { description: Email not found } } }
 */
emailRouter.get("/:emailId", requireAuth, async (req, res, next) => {
  try { const email = await findOrganizationEmail(emailIdSchema.parse(req.params).emailId, requireOrganizationId(req.user!.organizationId)); if (!email) return next(AppError.notFound("Email not found")); return res.json(email); } catch (err) { return next(err); }
});
emailRouter.delete("/:emailId", requireAuth, async (req, res, next) => {
  try { const email = await findOrganizationEmail(emailIdSchema.parse(req.params).emailId, requireOrganizationId(req.user!.organizationId)); if (!email) return next(AppError.notFound("Email not found")); await prisma.email.delete({ where: { id: email.id } }); return res.json({ success: true }); } catch (err) { return next(err); }
});

function emailFlagRoute(path: string, field: "isRead" | "isStarred", value: boolean) {
  emailRouter.patch(path, requireAuth, async (req, res, next) => {
    try { const email = await findOrganizationEmail(emailIdSchema.parse(req.params).emailId, requireOrganizationId(req.user!.organizationId)); if (!email) return next(AppError.notFound("Email not found")); return res.json(await prisma.email.update({ where: { id: email.id }, data: { [field]: value } })); } catch (err) { return next(err); }
  });
}

/** @openapi
 * /email/{emailId}/read: { patch: { tags: [Email], summary: Mark email as read, security: [{ bearerAuth: [] }], parameters: [{ in: path, name: emailId, required: true, schema: { type: string } }], responses: { 200: { description: Email updated } } } }
 * /email/{emailId}/star: { patch: { tags: [Email], summary: Star an email, security: [{ bearerAuth: [] }], parameters: [{ in: path, name: emailId, required: true, schema: { type: string } }], responses: { 200: { description: Email updated } } } }
 * /email/{emailId}/archive: { patch: { tags: [Email], summary: Archive an email, security: [{ bearerAuth: [] }], parameters: [{ in: path, name: emailId, required: true, schema: { type: string } }], responses: { 200: { description: Email updated } } } }
 */
emailFlagRoute("/:emailId/read", "isRead", true);
emailFlagRoute("/:emailId/star", "isStarred", true);
emailRouter.patch("/:emailId/archive", requireAuth, async (req, res, next) => {
  try {
    const email = await findOrganizationEmail(emailIdSchema.parse(req.params).emailId, requireOrganizationId(req.user!.organizationId));
    if (!email) return next(AppError.notFound("Email not found"));
    return res.json(await prisma.email.update({ where: { id: email.id }, data: { isArchived: true, folder: "ARCHIVE" } }));
  } catch (err) { return next(err); }
});

/** @openapi
 * /email/{emailId}/move:
 *   patch:
 *     tags: [Email]
 *     summary: Move an email to a folder
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: emailId, required: true, schema: { type: string } }]
 *     requestBody: { required: true, content: { application/json: { schema: { type: object, required: [folder], properties: { folder: { type: string, enum: [INBOX, SENT, DRAFTS, TRASH, ARCHIVE] } } } } } }
 *     responses: { 200: { description: Email moved } }
 */
emailRouter.patch("/:emailId/move", requireAuth, async (req, res, next) => {
  try { const email = await findOrganizationEmail(emailIdSchema.parse(req.params).emailId, requireOrganizationId(req.user!.organizationId)); if (!email) return next(AppError.notFound("Email not found")); const folder = mailboxFolderSchema.parse(req.body?.folder); return res.json(await prisma.email.update({ where: { id: email.id }, data: { folder, isArchived: folder === "ARCHIVE" } })); } catch (err) { return next(err); }
});


emailRouter.post("/webhook", requireAuth, async (req, res, next) => {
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

/**
 * @openapi
 * /email/oauth/gmail/connect:
 *   post:
 *     tags: [Email]
 *     summary: Start Gmail OAuth connect flow
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Returns the Google consent URL to redirect the user to
 *       400:
 *         description: User is not associated with an organization
 */
emailRouter.post("/oauth/gmail/connect", requireAuth, async (req, res, next) => {
  try {
    const user = req.user as any;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const state = encodeOAuthState(organizationId, user.userId);
    const url = getGoogleAuthUrl(state);

    return res.status(200).json({ url });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /email/oauth/callback:
 *   get:
 *     tags: [Email]
 *     summary: Gmail OAuth callback — exchanges code for tokens and stores the account
 *     parameters:
 *       - in: query
 *         name: code
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: state
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Gmail account connected successfully
 *       400:
 *         description: Missing or invalid code/state, or token exchange failed
 */
// NOTE: this route is hit directly by Google's redirect, not through the
// app's normal authenticated client flow — there is no req.user here.
// organizationId/userId are recovered from the signed `state` param instead.
// Intentionally NOT behind requireAuth.
emailRouter.get("/oauth/callback", async (req, res, next) => {
  try {
    const { code, state, error: googleError } = req.query;

    if (googleError) {
      return res.status(400).json({
        error: `Google OAuth error: ${googleError}`,
      });
    }

    if (typeof code !== "string" || typeof state !== "string") {
      return res.status(400).json({
        error: "Missing code or state query parameter",
      });
    }

    const { organizationId, userId } = decodeOAuthState(state);

    const tokens = await exchangeCodeForTokens(code);

    const account = await prisma.emailAccount.upsert({
      where: {
        userId_provider: {
          userId,
          provider: "GMAIL",
        },
      },
      update: {
        organizationId,
        emailAddress: tokens.emailAddress,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.expiresAt,
        scope: tokens.scope ?? undefined,
      },
      create: {
        organizationId,
        userId,
        provider: "GMAIL",
        emailAddress: tokens.emailAddress,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiresAt: tokens.expiresAt,
        scope: tokens.scope ?? undefined,
      },
    });

    return res.status(200).json({
      success: true,
      emailAddress: account.emailAddress,
    });
  } catch (err) {
    next(err);
  }
});
  
const createTemplateSchema = z.object({
  name: z.string().min(1),
  subject: z.string().min(1),
  body: z.string().min(1),
});

/**
 * @openapi
 * /email/templates:
 *   post:
 *     tags: [Email]
 *     summary: Create a reusable email template
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [name, subject, body]
 *             properties:
 *               name:
 *                 type: string
 *               subject:
 *                 type: string
 *               body:
 *                 type: string
 *     responses:
 *       201:
 *         description: Template created
 */
emailRouter.post("/templates", requireAuth, async (req, res, next) => {
  try {
    const user = req.user as any;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const input = createTemplateSchema.parse(req.body);

    const template = await prisma.emailTemplate.create({
      data: {
        organizationId,
        name: input.name,
        subject: input.subject,
        body: input.body,
      },
    });

    return res.status(201).json(template);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /email/templates:
 *   get:
 *     tags: [Email]
 *     summary: List reusable email templates
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: List of templates
 */
emailRouter.get("/templates", requireAuth, async (req, res, next) => {
  try {
    const user = req.user as any;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const templates = await prisma.emailTemplate.findMany({
      where: { organizationId },
      orderBy: { createdAt: "desc" },
    });

    return res.json(templates);
  } catch (err) {
    next(err);
  }
});

const scheduleSendSchema = z.object({
  to: z.string().email(),
  cc: z.array(z.string().email()).optional(),
  bcc: z.array(z.string().email()).optional(),
  subject: z.string().optional(),
  body: z.string().optional(),
  templateId: z.string().optional(),
  variables: z.record(z.string()).optional(),
  attachments: z.array(attachmentSchema).optional(),
  leadId: z.string().optional(),
  dealId: z.string().optional(),
  contactId: z.string().optional(),
  scheduledAt: z.string().datetime(),
});

/**
 * @openapi
 * /email/schedule-send:
 *   post:
 *     tags: [Email]
 *     summary: Schedule an email to be sent at a future time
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
 *               - scheduledAt
 *             properties:
 *               to:
 *                 type: string
 *                 format: email
 *               cc:
 *                 type: array
 *                 items:
 *                   type: string
 *               bcc:
 *                 type: array
 *                 items:
 *                   type: string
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
 *               attachments:
 *                 type: array
 *                 items:
 *                   type: object
 *               leadId:
 *                 type: string
 *                 nullable: true
 *               dealId:
 *                 type: string
 *                 nullable: true
 *               contactId:
 *                 type: string
 *                 nullable: true
 *               scheduledAt:
 *                 type: string
 *                 format: date-time
 *                 description: ISO 8601 timestamp for when the email should be sent
 *     responses:
 *       201:
 *         description: Email scheduled successfully
 *       400:
 *         description: Validation error, or scheduledAt is in the past
 *       404:
 *         description: Template not found
 */
emailRouter.post("/schedule-send", requireAuth, async (req, res, next) => {
  try {
    const user = req.user as any;
    const organizationId = user.organizationId;

    if (!organizationId) {
      return res.status(400).json({
        error: "User is not associated with an organization",
      });
    }

    const input = scheduleSendSchema.parse(req.body);

    const scheduledAt = new Date(input.scheduledAt);
    if (scheduledAt.getTime() <= Date.now()) {
      return res.status(400).json({
        error: "scheduledAt must be a future date/time",
      });
    }

    let subject = input.subject;
    let body = input.body;

    if (input.templateId) {
      const template = await prisma.emailTemplate.findFirst({
        where: { id: input.templateId, organizationId },
      });

      if (!template) {
        return res.status(404).json({ error: "Template not found" });
      }

      subject = replaceVariables(template.subject, input.variables || {});
      body = replaceVariables(template.body, input.variables || {});
    }

    if (!subject || !body) {
      return res.status(400).json({
        error: "subject and body are required when templateId is not provided",
      });
    }

    const scheduled = await prisma.scheduledEmail.create({
      data: {
        organizationId,
        to: input.to,
        cc: input.cc ?? [],
        bcc: input.bcc ?? [],
        subject,
        body,
        templateId: input.templateId ?? null,
        attachments: input.attachments ?? undefined,
        leadId: input.leadId ?? null,
        dealId: input.dealId ?? null,
        contactId: input.contactId ?? null,
        scheduledAt,
        status: "PENDING",
        createdById: user.userId ?? null,
      },
    });

    return res.status(201).json(scheduled);
  } catch (err) {
    next(err);
  }
});

const aiReplySuggestionSchema = z.object({
  emailId: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
  draftContext: z.string().max(10_000).optional(),
  tone: z.string().max(100).optional(),
}).refine((value) => value.emailId || value.threadId, {
  message: "emailId or threadId is required",
  path: ["emailId"],
});

const aiSubjectSuggestionSchema = z.object({
  draftBody: z.string().min(1).max(50_000),
  threadContext: z.string().max(50_000).optional(),
  purpose: z.string().max(500).optional(),
});

function aiFailure(error: unknown, operation: string): AppError {
  if (error instanceof EmailThreadNotFoundError) return AppError.notFound(error.message);
  const message = error instanceof Error ? error.message : "Unknown AI error";
  logger.error({ err: error, operation }, "Email AI operation failed");
  if (message === "AI request timed out") {
    return new AppError(ErrorCode.INTERNAL_ERROR, "AI service timed out. Please try again.", 504);
  }
  return new AppError(ErrorCode.INTERNAL_ERROR, "Unable to generate AI content. Please try again.", 502);
}

/**
 * @openapi
 * /email/ai-reply-suggestion:
 *   post:
 *     tags: [Email]
 *     summary: Generate AI reply suggestions for an email thread
 *     description: Resolves the full organization-scoped email thread from an email ID or Gmail thread ID and returns ready-to-send, context-aware replies.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               emailId:
 *                 type: string
 *                 description: Local Email record ID
 *               threadId:
 *                 type: string
 *                 description: Gmail thread ID
 *               draftContext:
 *                 type: string
 *                 maxLength: 10000
 *               tone:
 *                 type: string
 *                 example: Professional and concise
 *             anyOf:
 *               - required: [emailId]
 *               - required: [threadId]
 *     responses:
 *       200:
 *         description: Reply suggestions generated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     threadId: { type: string }
 *                     messageCount: { type: integer }
 *                     suggestions:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           tone: { type: string }
 *                           subject: { type: string }
 *                           body: { type: string }
 *                 meta: { type: object }
 *       400: { description: Invalid request or organization missing }
 *       401: { description: Unauthorized }
 *       404: { description: Email or thread not found }
 *       502: { description: AI provider failed }
 *       504: { description: AI provider timed out }
 */
/** Generate contextual, ready-to-send reply options for an email or Gmail thread. */
emailRouter.post("/ai-reply-suggestion", requireAuth, async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) throw AppError.badRequest("User is not associated with an organization");
    const input = aiReplySuggestionSchema.parse(req.body);
    const data = await emailAiService.generateReplySuggestion({
      emailId: input.emailId ?? input.threadId!, organizationId,
      draftContext: input.draftContext, tone: input.tone,
    });
    return res.status(200).json({ success: true, data, meta: { feature: "email-reply-suggestion" } });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof AppError) return next(error);
    return next(aiFailure(error, "reply-suggestion"));
  }
});

/**
 * @openapi
 * /email/{id}/ai-summary:
 *   post:
 *     tags: [Email]
 *     summary: Generate an AI summary of an email thread
 *     description: Uses the complete organization-scoped email or Gmail thread, while bounding long thread context for efficient generation.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Local Email record ID or Gmail thread ID
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Thread summary generated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     threadId: { type: string }
 *                     messageCount: { type: integer }
 *                     summary:
 *                       type: object
 *                       properties:
 *                         mainDiscussionPoints: { type: array, items: { type: string } }
 *                         decisionsMade: { type: array, items: { type: string } }
 *                         outstandingQuestions: { type: array, items: { type: string } }
 *                         actionItems: { type: array, items: { type: string } }
 *                         nextRecommendedSteps: { type: array, items: { type: string } }
 *                         sentiment: { type: string, enum: [POSITIVE, NEUTRAL, NEGATIVE, URGENT] }
 *                 meta: { type: object }
 *       400: { description: Invalid request or organization missing }
 *       401: { description: Unauthorized }
 *       404: { description: Email or thread not found }
 *       502: { description: AI provider failed }
 *       504: { description: AI provider timed out }
 */
/** Generate a structured summary for the full email or Gmail thread containing :id. */
emailRouter.post("/:id/ai-summary", requireAuth, async (req, res, next) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) throw AppError.badRequest("User is not associated with an organization");
    const id = z.string().min(1).parse(req.params.id);
    const data = await emailAiService.generateSummary(id, organizationId);
    return res.status(200).json({ success: true, data, meta: { feature: "email-thread-summary" } });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof AppError) return next(error);
    return next(aiFailure(error, "thread-summary"));
  }
});

/**
 * @openapi
 * /email/ai-subject-suggestion:
 *   post:
 *     tags: [Email]
 *     summary: Generate AI subject line suggestions for an email draft
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [draftBody]
 *             properties:
 *               draftBody: { type: string, maxLength: 50000 }
 *               threadContext: { type: string, maxLength: 50000 }
 *               purpose: { type: string, maxLength: 500 }
 *     responses:
 *       200:
 *         description: Subject suggestions generated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 data:
 *                   type: object
 *                   properties:
 *                     subjectLines:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           subject: { type: string }
 *                           rationale: { type: string }
 *                           confidence: { type: number, format: float }
 *                 meta: { type: object }
 *       400: { description: Invalid request or organization missing }
 *       401: { description: Unauthorized }
 *       502: { description: AI provider failed }
 *       504: { description: AI provider timed out }
 */
/** Generate professional subjects for a new email draft. */
emailRouter.post("/ai-subject-suggestion", requireAuth, async (req, res, next) => {
  try {
    if (!req.user?.organizationId) throw AppError.badRequest("User is not associated with an organization");
    const input = aiSubjectSuggestionSchema.parse(req.body);
    const data = await emailAiService.generateSubjectSuggestion(input);
    return res.status(200).json({ success: true, data, meta: { feature: "email-subject-suggestion" } });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof AppError) return next(error);
    return next(aiFailure(error, "subject-suggestion"));
  }
});
