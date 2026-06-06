import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

type SendEmailPayload = {
  to: string;
  subject: string;
  body: string;
};

export async function sendEmail({
  to,
  subject,
  body,
}: SendEmailPayload) {
  const from = process.env.EMAIL_FROM;

  if (!from) {
    throw new Error("EMAIL_FROM environment variable is not set");
  }

  const response = await resend.emails.send({
    from,
    to,
    subject,
    html: body,
  });

  return response;
}