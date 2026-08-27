import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY || "re_placeholder_key");

export interface EmailAttachmentInput {
  filename: string;
  url?: string;
  content?: string; // base64
}

type SendEmailPayload = {
  to: string;
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  attachments?: EmailAttachmentInput[];
};

export async function sendEmail({
  to,
  cc,
  bcc,
  subject,
  body,
  attachments,
}: SendEmailPayload) {
  const from = process.env.EMAIL_FROM;
  if (!from) {
    throw new Error("EMAIL_FROM environment variable is not set");
  }

  const response = await resend.emails.send({
    from,
    to,
    ...(cc && cc.length > 0 ? { cc } : {}),
    ...(bcc && bcc.length > 0 ? { bcc } : {}),
    subject,
    html: body,
    ...(attachments && attachments.length > 0
      ? {
          attachments: attachments.map((a) => ({
            filename: a.filename,
            ...(a.content ? { content: a.content } : {}),
            ...(a.url ? { path: a.url } : {}),
          })),
        }
      : {}),
  });

  return response;
}