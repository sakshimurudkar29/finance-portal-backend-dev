import { google } from "googleapis";
import { prisma } from "../lib/prisma";
import { CommunicationNotificationAdapter } from "./notification/adapters/communicationNotification.adapter";
import { logger } from "../shared/logger";

const GMAIL_FOLDER_LABEL_MAP: Record<string, string> = {
  INBOX: "INBOX",
  SENT: "SENT",
  DRAFTS: "DRAFT",
  TRASH: "TRASH",
};

function getOAuthClientFor(accessToken: string, refreshToken: string, expiryDate: number) {
  const client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
  client.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
    expiry_date: expiryDate,
  });
  return client;
}

async function getAuthorizedClientForUser(userId: string) {
  const account = await prisma.emailAccount.findUnique({
    where: { userId_provider: { userId, provider: "GMAIL" } },
  });

  if (!account) {
    throw new Error("No connected Gmail account found for this user.");
  }

  const client = getOAuthClientFor(account.accessToken, account.refreshToken, account.tokenExpiresAt.getTime());

  if (account.tokenExpiresAt.getTime() <= Date.now()) {
    const { credentials } = await client.refreshAccessToken();
    client.setCredentials(credentials);
    await prisma.emailAccount.update({
      where: { id: account.id },
      data: {
        accessToken: credentials.access_token ?? account.accessToken,
        tokenExpiresAt: credentials.expiry_date ? new Date(credentials.expiry_date) : account.tokenExpiresAt,
      },
    });
  }

  return { client, account };
}

function extractHeader(headers: { name?: string | null; value?: string | null }[] | undefined, name: string) {
  return headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? null;
}

function extractEmailAddress(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const match = headerValue.match(/<([^>]+)>/);
  return (match ? match[1] : headerValue).trim().toLowerCase();
}

function decodeBody(payload: any): string {
  if (!payload) return "";

  if (payload.body?.data) {
    return Buffer.from(payload.body.data, "base64").toString("utf-8");
  }

  if (payload.parts) {
    const htmlPart = payload.parts.find((p: any) => p.mimeType === "text/html");
    const textPart = payload.parts.find((p: any) => p.mimeType === "text/plain");
    const part = htmlPart ?? textPart;
    if (part?.body?.data) {
      return Buffer.from(part.body.data, "base64").toString("utf-8");
    }
    // Recurse into nested multipart messages
    for (const p of payload.parts) {
      const nested = decodeBody(p);
      if (nested) return nested;
    }
  }

  return "";
}

async function autoLinkEntities(organizationId: string, participantEmails: string[]) {
  const emails = participantEmails.filter(Boolean);
  if (emails.length === 0) return { leadId: null, contactId: null, dealId: null };

  const contact = await prisma.contact.findFirst({
    where: { organizationId, email: { in: emails } },
  });

  const lead = await prisma.lead.findFirst({
    where: { organizationId, email: { in: emails } },
  });

  let dealId: string | null = null;
  if (contact) {
    const deal = await prisma.deal.findFirst({
      where: { organizationId, contactId: contact.id, stage: { notIn: ["WON", "LOST"] } },
      orderBy: { createdAt: "desc" },
    });
    dealId = deal?.id ?? null;
  }

  return {
    leadId: lead?.id ?? null,
    contactId: contact?.id ?? null,
    dealId,
  };
}

export interface GmailSyncResult {
  synced: number;
  skipped: number;
  folder: string;
}

// Fetches recent Gmail messages for the given folder and upserts them into
// the Email table, auto-linking each message to a Lead/Contact/Deal when the
// sender or recipient address matches an existing record.
export async function syncGmailFolder(
  organizationId: string,
  userId: string,
  folder: keyof typeof GMAIL_FOLDER_LABEL_MAP = "INBOX",
  maxResults = 20
): Promise<GmailSyncResult> {
  const { client, account } = await getAuthorizedClientForUser(userId);
  const gmail = google.gmail({ version: "v1", auth: client });

  const label = GMAIL_FOLDER_LABEL_MAP[folder];

  const listResponse = await gmail.users.messages.list({
    userId: "me",
    labelIds: [label],
    maxResults,
  });

  const messageRefs = listResponse.data.messages ?? [];

  let synced = 0;
  let skipped = 0;

  for (const ref of messageRefs) {
    if (!ref.id) continue;

    const existing = await prisma.email.findUnique({ where: { gmailMessageId: ref.id } });
    if (existing) {
      skipped += 1;
      continue;
    }

    const messageResponse = await gmail.users.messages.get({
      userId: "me",
      id: ref.id,
      format: "full",
    });

    const message = messageResponse.data;
    const headers = message.payload?.headers;

    const fromRaw = extractHeader(headers, "From");
    const toRaw = extractHeader(headers, "To");
    const subject = extractHeader(headers, "Subject") ?? "(no subject)";

    const fromEmail = extractEmailAddress(fromRaw);
    const toEmail = extractEmailAddress(toRaw);
    const isInbound = folder === "INBOX";

    const body = decodeBody(message.payload);

    const { leadId, contactId, dealId } = await autoLinkEntities(
      organizationId,
      [fromEmail, toEmail].filter((e): e is string => !!e)
    );

    const createdEmail = await prisma.email.create({
      data: {
        organizationId,
        to: toEmail ?? account.emailAddress,
        subject,
        body,
        gmailMessageId: message.id,
        gmailThreadId: message.threadId,
        direction: isInbound ? "INBOUND" : "OUTBOUND",
        folder,
        status: "SENT",
        leadId,
        contactId,
        dealId,
      },
    });

    if (isInbound) {
      try {
        const senderName = fromRaw ? fromRaw.replace(/<.*>/, "").replace(/"/g, "").trim() : undefined;
        await CommunicationNotificationAdapter.notifyEmailReceived({
          organizationId,
          emailId: createdEmail.id,
          subject,
          fromAddress: fromEmail ?? fromRaw ?? "unknown",
          senderName: senderName || fromEmail || undefined,
          recipientEmail: toEmail ?? account.emailAddress,
        });
      } catch (notifErr: any) {
        logger.error({ err: notifErr?.message, emailId: createdEmail.id }, "Failed to dispatch email received notification");
      }
    }

    synced += 1;
  }

  return { synced, skipped, folder };
}