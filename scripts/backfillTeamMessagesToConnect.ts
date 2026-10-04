import {
  CommunicationChannelVisibility,
  CommunicationMemberRole,
  ConversationType,
  MessageType,
  PrismaClient,
  TeamMessageType,
} from "@prisma/client";

const prisma = new PrismaClient();
const BATCH_SIZE = 100;
const dryRun = process.argv.includes("--dry-run");

type Counts = {
  scanned: number;
  createdMessages: number;
  skippedMessages: number;
  createdConversations: number;
  createdChannels: number;
  createdMembers: number;
};

const counts: Counts = {
  scanned: 0,
  createdMessages: 0,
  skippedMessages: 0,
  createdConversations: 0,
  createdChannels: 0,
  createdMembers: 0,
};

function channelSlug(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "channel";
}

async function uniqueChannelSlug(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  organizationId: string,
  base: string,
  channelName: string
) {
  const existingByName = await tx.channel.findFirst({
    where: { organizationId, name: channelName },
    select: { slug: true },
  });
  if (existingByName) return existingByName.slug;

  let slug = base;
  let suffix = 2;
  while (await tx.channel.findFirst({ where: { organizationId, slug }, select: { id: true } })) {
    slug = `${base}-${suffix}`;
    suffix += 1;
  }
  return slug;
}

async function migrateTeamMessage(teamMessage: {
  id: string;
  organizationId: string;
  senderId: string;
  receiverId: string | null;
  channel: string | null;
  content: string;
  type: TeamMessageType;
  createdAt: Date;
}) {
  if (await prisma.message.findUnique({ where: { id: teamMessage.id }, select: { id: true } })) {
    counts.skippedMessages += 1;
    return;
  }

  if (dryRun) {
    counts.createdMessages += 1;
    return;
  }

  await prisma.$transaction(async (tx) => {
    if (teamMessage.type === TeamMessageType.DIRECT) {
      if (!teamMessage.receiverId) {
        throw new Error(`DIRECT TeamMessage ${teamMessage.id} has no receiverId.`);
      }

      const directKey = [teamMessage.senderId, teamMessage.receiverId].sort().join(":");
      let conversation = await tx.conversation.findUnique({
        where: { organizationId_directKey: { organizationId: teamMessage.organizationId, directKey } },
        select: { id: true },
      });

      if (!conversation) {
        conversation = await tx.conversation.create({
          data: {
            organizationId: teamMessage.organizationId,
            type: ConversationType.DIRECT,
            directKey,
            createdById: teamMessage.senderId,
          },
          select: { id: true },
        });
        counts.createdConversations += 1;
      }

      for (const userId of [teamMessage.senderId, teamMessage.receiverId]) {
        const result = await tx.conversationMember.createMany({
          data: [{
            organizationId: teamMessage.organizationId,
            conversationId: conversation.id,
            userId,
          }],
          skipDuplicates: true,
        });
        counts.createdMembers += result.count;
      }

      await tx.message.create({
        data: {
          id: teamMessage.id,
          organizationId: teamMessage.organizationId,
          senderId: teamMessage.senderId,
          conversationId: conversation.id,
          content: teamMessage.content,
          type: MessageType.TEXT,
          createdAt: teamMessage.createdAt,
        },
      });
    } else {
      const channelName = teamMessage.channel?.trim();
      if (!channelName) {
        throw new Error(`CHANNEL TeamMessage ${teamMessage.id} has no channel.`);
      }

      const slug = await uniqueChannelSlug(tx, teamMessage.organizationId, channelSlug(channelName), channelName);
      let channel = await tx.channel.findFirst({
        where: { organizationId: teamMessage.organizationId, slug },
        select: { id: true },
      });

      if (!channel) {
        const earliest = await tx.teamMessage.findFirst({
          where: {
            organizationId: teamMessage.organizationId,
            type: TeamMessageType.CHANNEL,
            channel: teamMessage.channel,
          },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          select: { senderId: true },
        });
        channel = await tx.channel.create({
          data: {
            organizationId: teamMessage.organizationId,
            name: channelName,
            slug,
            visibility: CommunicationChannelVisibility.PUBLIC,
            createdById: earliest?.senderId ?? teamMessage.senderId,
          },
          select: { id: true },
        });
        counts.createdChannels += 1;
      }

      const result = await tx.channelMember.createMany({
        data: [{
          organizationId: teamMessage.organizationId,
          channelId: channel.id,
          userId: teamMessage.senderId,
          role: CommunicationMemberRole.MEMBER,
        }],
        skipDuplicates: true,
      });
      counts.createdMembers += result.count;

      await tx.message.create({
        data: {
          id: teamMessage.id,
          organizationId: teamMessage.organizationId,
          senderId: teamMessage.senderId,
          channelId: channel.id,
          content: teamMessage.content,
          type: MessageType.TEXT,
          createdAt: teamMessage.createdAt,
        },
      });
    }
  });

  counts.createdMessages += 1;
}

async function main() {
  const total = await prisma.teamMessage.count();
  console.log(`Starting TeamMessage -> Connect backfill (${total} rows${dryRun ? ", dry run" : ""}).`);

  for (let skip = 0; skip < total; skip += BATCH_SIZE) {
    const batch = await prisma.teamMessage.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip,
      take: BATCH_SIZE,
      select: {
        id: true,
        organizationId: true,
        senderId: true,
        receiverId: true,
        channel: true,
        content: true,
        type: true,
        createdAt: true,
      },
    });

    for (const row of batch) {
      counts.scanned += 1;
      await migrateTeamMessage(row);
    }
    console.log(`Processed ${Math.min(skip + batch.length, total)}/${total}.`);
  }

  const connectCount = await prisma.message.count();
  if (dryRun) {
    console.log(JSON.stringify({ ...counts, teamMessages: total, connectMessages: connectCount }, null, 2));
    console.log("Dry run complete: no TeamMessage, Conversation, Channel, member, or Message rows were changed.");
    return;
  }

  let verified = 0;
  for (let skip = 0; skip < total; skip += BATCH_SIZE) {
    const ids = await prisma.teamMessage.findMany({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip,
      take: BATCH_SIZE,
      select: { id: true },
    });
    verified += await prisma.message.count({ where: { id: { in: ids.map(({ id }) => id) } } });
  }
  if (verified !== total) {
    throw new Error(`Verification failed: found ${verified}/${total} TeamMessage IDs in Connect Message.`);
  }

  console.log(JSON.stringify({ ...counts, teamMessages: total, connectMessages: connectCount }, null, 2));
  console.log("Verification passed: every TeamMessage ID exists in Connect Message.");
}

main()
  .catch((error) => {
    console.error("TeamMessage backfill failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
