import { prisma } from "../lib/prisma";
import { sendEmail } from "./emailService";

// Runs on a cron schedule (see app.ts). Finds ScheduledEmail records whose
// scheduledAt time has passed and are still PENDING, sends them, and marks
// them SENT/FAILED. Also links the resulting Email record via sentEmailId.
export async function processDueScheduledEmails(): Promise<{ processed: number; sent: number; failed: number }> {
  const due = await prisma.scheduledEmail.findMany({
    where: {
      status: "PENDING",
      scheduledAt: { lte: new Date() },
    },
    take: 50,
  });

  let sent = 0;
  let failed = 0;

  for (const item of due) {
    try {
      const result = await sendEmail({
        to: item.to,
        cc: item.cc,
        bcc: item.bcc,
        subject: item.subject,
        body: item.body,
        attachments: (item.attachments as any) ?? undefined,
      });

      const email = await prisma.email.create({
        data: {
          organizationId: item.organizationId,
          to: item.to,
          cc: item.cc,
          bcc: item.bcc,
          subject: item.subject,
          body: item.body,
          attachments: item.attachments ?? undefined,
          templateId: item.templateId,
          leadId: item.leadId,
          dealId: item.dealId,
          contactId: item.contactId,
          providerMessageId: result.data?.id ?? null,
          status: "SENT",
          folder: "SENT",
        },
      });

      await prisma.scheduledEmail.update({
        where: { id: item.id },
        data: { status: "SENT", sentEmailId: email.id },
      });

      sent += 1;
    } catch (err: any) {
      await prisma.scheduledEmail.update({
        where: { id: item.id },
        data: { status: "FAILED", errorMessage: err?.message ?? "Unknown error" },
      });
      failed += 1;
    }
  }

  return { processed: due.length, sent, failed };
}