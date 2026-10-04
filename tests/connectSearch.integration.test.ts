import { randomUUID } from "crypto";
import { prisma } from "../src/lib/prisma";
import { messageService } from "../src/services/communication/message.service";

describe("Connect search against local Postgres", () => {
  const runIntegration = Boolean(process.env.DATABASE_URL);

  (runIntegration ? it : it.skip)(
    "treats percent and underscore as literal search characters",
    async () => {
      const organization = await prisma.organization.findFirst({ select: { id: true } });
      const creator = await prisma.user.findFirst({
        where: organization ? { organizationId: organization.id } : undefined,
        select: { id: true, organizationId: true },
      });
      if (!organization || !creator || creator.organizationId !== organization.id) {
        throw new Error("A local organization and user are required for this integration test.");
      }

      const suffix = randomUUID();
      const channel = await prisma.channel.create({
        data: {
          organizationId: organization.id,
          name: `Connect search ${suffix}`,
          slug: `connect-search-${suffix}`,
          createdById: creator.id,
          visibility: "PUBLIC",
        },
      });
      try {
        await prisma.message.createMany({
          data: [
            { organizationId: organization.id, senderId: creator.id, channelId: channel.id, content: "50% off" },
            { organizationId: organization.id, senderId: creator.id, channelId: channel.id, content: "500 off" },
            { organizationId: organization.id, senderId: creator.id, channelId: channel.id, content: "a_b" },
            { organizationId: organization.id, senderId: creator.id, channelId: channel.id, content: "axb" },
          ],
        });

        const user = { userId: creator.id, organizationId: organization.id };
        const percentResults = await messageService.searchMessages(user, {
          q: "50%",
          channelId: channel.id,
          limit: 50,
        });
        const underscoreResults = await messageService.searchMessages(user, {
          q: "a_b",
          channelId: channel.id,
          limit: 50,
        });

        expect(percentResults.data.map((message) => message.content)).toEqual(["50% off"]);
        expect(underscoreResults.data.map((message) => message.content)).toEqual(["a_b"]);
      } finally {
        await prisma.channel.delete({ where: { id: channel.id } });
      }
    },
    30_000
  );
});
