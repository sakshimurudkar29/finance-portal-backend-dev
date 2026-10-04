import { prisma } from "../src/lib/prisma";
import { communicationAuth } from "../src/services/communication/communicationAuth.service";
import { channelService } from "../src/services/communication/channel.service";
import { conversationService } from "../src/services/communication/conversation.service";
import { messageService } from "../src/services/communication/message.service";
import {
  messageLinkListQuerySchema,
  messageListQuerySchema,
  sendMessageSchema,
} from "../src/validators/communication.validator";

const user = { userId: "user-a", organizationId: "org-a" };

describe("Connect communication domain", () => {
  afterEach(() => jest.restoreAllMocks());

  it("returns 404 for cross-organization channel and conversation access", async () => {
    jest.spyOn(prisma.channel, "findFirst").mockResolvedValue(null);
    jest.spyOn(prisma.conversation, "findFirst").mockResolvedValue(null);

    await expect(communicationAuth.assertChannelAccess(user, "channel-b")).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(communicationAuth.assertConversationMember(user, "conversation-b")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("returns 404 for cross-organization message access", async () => {
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(null);
    await expect(messageService.editMessage(user, "message-b", "changed")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("rejects duplicate ChannelMember and ConversationMember records", async () => {
    jest.spyOn(prisma.channel, "findFirst").mockResolvedValue({
      id: "channel-a",
      organizationId: "org-a",
      visibility: "PUBLIC",
      archivedAt: null,
    } as any);
    jest.spyOn(prisma.user, "findFirst").mockResolvedValue({ id: "user-b" } as any);
    jest.spyOn(prisma.channelMember, "findFirst").mockResolvedValue({
      id: "member-a",
      role: "OWNER",
    } as any);
    jest.spyOn(prisma.channelMember, "findUnique").mockResolvedValue({ id: "member-a" } as any);
    await expect(channelService.addMember(user, "channel-a", { userId: "user-b", role: "MEMBER" })).rejects.toMatchObject({
      statusCode: 409,
    });

    jest.spyOn(prisma.conversation, "findFirst").mockResolvedValue({
      id: "conversation-a",
      organizationId: "org-a",
      type: "GROUP",
    } as any);
    jest.spyOn(prisma.conversationMember, "findFirst").mockResolvedValue({
      id: "membership-a",
      role: "OWNER",
    } as any);
    jest.spyOn(prisma.user, "findFirst").mockResolvedValue({ id: "user-b" } as any);
    jest.spyOn(prisma.conversationMember, "findUnique").mockResolvedValue({ id: "member-b" } as any);
    await expect(conversationService.addMember(user, "conversation-a", "user-b")).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it("prevents duplicate direct conversations with the directKey", async () => {
    jest.spyOn(prisma.user, "findFirst").mockResolvedValue({ id: "user-b" } as any);
    const existing = { id: "conversation-a", directKey: "user-a:user-b" };
    const findUnique = jest.spyOn(prisma.conversation, "findUnique").mockResolvedValue(existing as any);

    await expect(conversationService.createOrGetDirectConversation(user, "user-b")).resolves.toEqual(existing);
    expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { organizationId_directKey: { organizationId: "org-a", directKey: "user-a:user-b" } },
    }));
  });

  it("does not expose private channels to non-members", async () => {
    const findMany = jest.spyOn(prisma.channel, "findMany").mockResolvedValue([]);
    await expect(channelService.listChannels(user, false)).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        OR: [
          { visibility: "PUBLIC" },
          { members: { some: { userId: "user-a", organizationId: "org-a" } } },
        ],
      }),
    }));
  });

  it("prevents non-sender edits and allows only sender or channel admin deletion", async () => {
    const message = {
      id: "message-a",
      organizationId: "org-a",
      senderId: "user-b",
      channelId: null,
      conversationId: "conversation-a",
      deletedAt: null,
    };
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(message as any);
    jest.spyOn(communicationAuth, "assertCanModifyMessage").mockRejectedValue(
      new Error("You do not have permission to modify this message.")
    );
    await expect(messageService.editMessage(user, "message-a", "changed")).rejects.toThrow();

    const deletedMessage = { ...message, senderId: "user-a" };
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(deletedMessage as any);
    jest.spyOn(communicationAuth, "assertCanModifyMessage").mockImplementation(async (_user, resource) => {
      if (resource.deletedAt) {
        throw { statusCode: 404 };
      }
    });
    jest.spyOn(prisma.message, "update").mockResolvedValue({ ...deletedMessage, deletedAt: new Date() } as any);
    await expect(messageService.deleteMessage(user, "message-a")).resolves.toBeDefined();

    jest.spyOn(prisma.message, "findFirst").mockResolvedValue({ ...deletedMessage, deletedAt: new Date() } as any);
    await expect(messageService.editMessage(user, "message-a", "again")).rejects.toMatchObject({ statusCode: 404 });
  });

  it("prevents removing or demoting the last conversation owner", async () => {
    jest.spyOn(prisma.conversation, "findFirst").mockResolvedValue({
      id: "conversation-a",
      organizationId: "org-a",
      type: "GROUP",
    } as any);
    jest.spyOn(prisma.conversationMember, "findFirst").mockResolvedValue({
      id: "membership-a",
      role: "OWNER",
    } as any);
    jest.spyOn(prisma.conversationMember, "count").mockResolvedValue(1);

    await expect(conversationService.updateMember(user, "conversation-a", "user-a", "MEMBER")).rejects.toMatchObject({
      statusCode: 409,
    });
    await expect(conversationService.removeMember(user, "conversation-a", "user-a")).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it("supports first page, last page, empty results, and rejects limits above the maximum", async () => {
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue({
      id: "message-1",
      createdAt: new Date("2026-01-01"),
    } as any);
    jest.spyOn(prisma.message, "findMany")
      .mockResolvedValueOnce([
        { id: "message-2", createdAt: new Date("2026-01-02"), reactions: [], mentions: [], replies: [], _count: { replies: 0 } },
        { id: "message-1", createdAt: new Date("2026-01-01"), reactions: [], mentions: [], replies: [], _count: { replies: 0 } },
      ] as any)
      .mockResolvedValueOnce([] as any)
      .mockResolvedValueOnce([
        { id: "message-3", createdAt: new Date("2026-01-03"), reactions: [], mentions: [], replies: [], _count: { replies: 0 } },
      ] as any);
    await expect(messageService.listMessages(user, { channelId: "channel-a", limit: 2 })).resolves.toMatchObject({
      data: [{ id: "message-1" }, { id: "message-2" }],
      nextCursor: "message-1",
    });
    await expect(messageService.listMessages(user, { channelId: "channel-a", limit: 2, cursor: "message-1" }))
      .resolves.toEqual({ data: [], nextCursor: null });
    await expect(messageService.listMessages(user, { channelId: "channel-a", limit: 2 }))
      .resolves.toMatchObject({ data: [{ id: "message-3" }], nextCursor: null });

    expect(messageListQuerySchema.parse({ channelId: "channel-a", limit: 50 })).toEqual(
      expect.objectContaining({ channelId: "channel-a", limit: 50 })
    );
    expect(messageListQuerySchema.parse({ conversationId: "conversation-a", limit: 100 })).toEqual(
      expect.objectContaining({ conversationId: "conversation-a", limit: 100 })
    );
    expect(messageListQuerySchema.parse({ channelId: "channel-a", limit: 50, cursor: "last-id" })).toEqual(
      expect.objectContaining({ cursor: "last-id" })
    );
    expect(() => messageListQuerySchema.parse({ channelId: "channel-a", limit: 101 })).toThrow();
    expect(messageListQuerySchema.parse({ channelId: "channel-a", limit: 1 })).toBeDefined();
    expect(prisma.message.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ parentMessageId: null }),
    }));
  });

  it("rejects client SYSTEM messages and hides inaccessible attachments", async () => {
    expect(() => sendMessageSchema.parse({
      channelId: "channel-a",
      content: "system",
      type: "SYSTEM",
    })).toThrow();

    jest.spyOn(communicationAuth, "assertOrganization").mockResolvedValue("org-a");
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.fileUpload, "findMany").mockResolvedValue([{
      id: "file-a",
      uploadedById: "user-b",
      projectId: null,
    }] as any);

    await expect(messageService.sendMessage(user, {
      channelId: "channel-a",
      content: "message",
      attachments: ["file-a"],
    })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("requires both target filters for linked-message listing", () => {
    expect(() => messageLinkListQuerySchema.parse({ limit: 20 })).toThrow();
    expect(messageLinkListQuerySchema.parse({
      targetType: "TASK",
      targetId: "task-a",
      limit: 20,
    })).toEqual(expect.objectContaining({ targetType: "TASK", targetId: "task-a" }));
  });

  it("hides missing linked targets instead of returning a server error", async () => {
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue({
      id: "message-a",
      organizationId: "org-a",
      senderId: "user-a",
      channelId: "channel-a",
      conversationId: null,
      deletedAt: null,
    } as any);
    jest.spyOn(prisma.messageLink, "findMany").mockResolvedValue([{
      id: "link-a",
      messageId: "message-a",
      targetType: "TASK",
      targetId: "missing-task",
      createdById: "user-a",
      createdAt: new Date("2026-01-01"),
    }] as any);
    jest.spyOn(prisma.task, "findFirst").mockResolvedValue(null);

    await expect(messageService.listMessageLinks(user, "message-a")).resolves.toEqual([]);
  });
});
