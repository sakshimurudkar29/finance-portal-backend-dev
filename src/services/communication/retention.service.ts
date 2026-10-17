import { prisma } from "../../lib/prisma";

const retentionDays = Number(process.env.COMMUNICATION_DELETED_RETENTION_DAYS ?? 90);

export async function purgeDeletedCommunicationMessages(now = new Date()) {
  const cutoff = new Date(now.getTime() - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000);
  const candidates = await prisma.message.findMany({
    where: { deletedAt: { not: null, lte: cutoff }, purgedAt: null },
    select: { id: true, organizationId: true },
    take: 500,
  });
  if (!candidates.length) return { purged: 0 };

  const result = await prisma.$transaction(async (tx) => {
    await tx.messageAttachment.deleteMany({ where: { messageId: { in: candidates.map((message) => message.id) } } });
    return tx.message.updateMany({
      where: { id: { in: candidates.map((message) => message.id) }, purgedAt: null },
      data: { content: "[Message permanently purged]", purgedAt: now },
    });
  });
  return { purged: result.count };
}
