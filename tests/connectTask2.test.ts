import { prisma } from "../src/lib/prisma";
import { communicationAuth } from "../src/services/communication/communicationAuth.service";
import { messageService } from "../src/services/communication/message.service";

const user = { userId: "user-a", organizationId: "org-a", role: "USER" };
const message = {
  id: "message-a",
  organizationId: "org-a",
  senderId: "user-b",
  channelId: "channel-a",
  conversationId: null,
  deletedAt: null,
};

const communicationPayload = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  organizationId: "org-a",
  senderId: "user-b",
  channelId: "channel-a",
  conversationId: null,
  parentMessageId: null,
  content: id,
  createdAt: new Date(),
  editedAt: null,
  deletedAt: null,
  type: "TEXT",
  sender: { id: "user-b", name: "User", email: "user@example.com", avatarUrl: null },
  attachments: [],
  reactions: [],
  mentions: [],
  replies: [],
  _count: { replies: 0 },
  ...overrides,
});

describe("Task 2 Connect behavior", () => {
  afterEach(() => jest.restoreAllMocks());

  it("makes duplicate reactions idempotent and rejects deleted messages", async () => {
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(message as any);
    const upsert = jest.spyOn(prisma.messageReaction, "upsert").mockResolvedValue({
      emoji: "👍",
    } as any);

    await expect(messageService.addCommunicationReaction(user, "message-a", "👍"))
      .resolves.toMatchObject({ action: "added", emoji: "👍" });
    await expect(messageService.addCommunicationReaction(user, "message-a", "👍"))
      .resolves.toMatchObject({ action: "added", emoji: "👍" });
    expect(upsert).toHaveBeenCalledTimes(2);

    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(null);
    await expect(messageService.addCommunicationReaction(user, "message-a", "❤️"))
      .rejects.toMatchObject({ statusCode: 404 });
  });

  it("rejects deleted and nested reply parents and excludes replies from the main list", async () => {
    jest.spyOn(prisma.message, "findFirst")
      .mockResolvedValueOnce({ ...message, deletedAt: new Date() } as any);
    await expect(messageService.sendReply(user, "deleted-parent", {
      content: "reply",
      attachments: [],
      mentions: { userIds: [], types: [] },
    })).rejects.toMatchObject({ statusCode: 404 });

    jest.spyOn(prisma.message, "findFirst")
      .mockResolvedValueOnce({ ...message, id: "reply-a", parentMessageId: "parent-a" } as any)
      .mockResolvedValueOnce({ ...message, id: "reply-a", parentMessageId: "parent-a" } as any);
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    await expect(messageService.sendReply(user, "reply-a", {
      content: "nested",
      attachments: [],
      mentions: { userIds: [], types: [] },
    })).rejects.toMatchObject({ statusCode: 400 });

    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    const findMany = jest.spyOn(prisma.message, "findMany").mockResolvedValue([
      communicationPayload("top-level"),
    ] as any);
    await expect(messageService.listMessages(user, { channelId: "channel-a", limit: 50 }))
      .resolves.toMatchObject({ data: [{ id: "top-level" }] });
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ parentMessageId: null }),
    }));
  });

  it("rejects inaccessible private-channel user mentions and stores CHANNEL/HERE with null user IDs", async () => {
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.channel, "findFirst").mockResolvedValue({ visibility: "PRIVATE" } as any);
    jest.spyOn(prisma.user, "findMany").mockResolvedValue([] as any);
    await expect(messageService.sendMessage(user, {
      channelId: "channel-a",
      content: "mention",
      mentions: { userIds: ["private-user"], types: [] },
    })).rejects.toMatchObject({ statusCode: 400 });

    jest.spyOn(prisma.channel, "findFirst").mockResolvedValue({ visibility: "PUBLIC" } as any);
    jest.spyOn(prisma.user, "findMany").mockResolvedValue([] as any);
    jest.spyOn(prisma.message, "create").mockResolvedValue(communicationPayload("mention-message") as any);
    const created = jest.spyOn(prisma.message, "create");
    await messageService.sendMessage(user, {
      channelId: "channel-a",
      content: "broadcast",
      mentions: { userIds: [], types: ["CHANNEL", "HERE"] },
    });
    expect(created.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({
      data: expect.objectContaining({
        mentions: {
          create: [
            { organizationId: "org-a", userId: null, mentionType: "CHANNEL" },
            { organizationId: "org-a", userId: null, mentionType: "HERE" },
          ],
        },
      }),
    }));
  });

  it("does not move read cursors backwards and excludes own/deleted unread messages", async () => {
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.message, "findFirst")
      .mockResolvedValueOnce({ id: "z-message", createdAt: new Date("2026-01-02") } as any)
      .mockResolvedValueOnce({ id: "a-message", createdAt: new Date("2026-01-01") } as any);
    jest.spyOn(prisma.messageReadState, "findUnique").mockImplementation(async () => ({
      id: "read-state",
      lastReadMessageId: "z-message",
      lastReadAt: new Date(),
    } as any));
    jest.spyOn(prisma.message, "findUnique").mockResolvedValue({
      id: "z-message",
      createdAt: new Date("2026-01-02"),
    } as any);
    const upsert = jest.spyOn(prisma.messageReadState, "upsert").mockResolvedValue({
      id: "read-state",
      lastReadMessageId: "z-message",
    } as any);
    await expect(messageService.markRead(user, { channelId: "channel-a" }, "older"))
      .resolves.toMatchObject({ lastReadMessageId: "z-message" });
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({
      update: expect.objectContaining({ lastReadMessageId: "z-message" }),
    }));

    jest.spyOn(prisma.channel, "findMany").mockResolvedValue([{ id: "channel-a" }] as any);
    jest.spyOn(prisma.conversation, "findMany").mockResolvedValue([] as any);
    jest.spyOn(prisma, "$queryRaw")
      .mockResolvedValueOnce([{ resourceId: "channel-a", unreadCount: BigInt(1) }])
      .mockResolvedValueOnce([]);
    await expect(messageService.getUnreadCounts(user)).resolves.toEqual({
      channels: [{ channelId: "channel-a", unreadCount: 1 }],
      conversations: [],
    });
  });

  it("rejects inaccessible attachments, restricts channel pins to admins, and hides inaccessible saved messages", async () => {
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(message as any);
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.fileUpload, "findMany").mockResolvedValue([{
      id: "file-a",
      uploadedById: "user-b",
      projectId: null,
    }] as any);
    await expect(messageService.sendMessage(user, {
      channelId: "channel-a",
      content: "file",
      attachments: ["file-a"],
    })).rejects.toMatchObject({ statusCode: 404 });

    jest.spyOn(communicationAuth, "assertChannelAdmin").mockRejectedValue({ statusCode: 403 });
    await expect(messageService.pinMessage(user, "message-a")).rejects.toMatchObject({ statusCode: 403 });

    jest.spyOn(prisma.savedMessage, "findMany").mockResolvedValue([]);
    await expect(messageService.listSavedMessages(user, { limit: 50 }))
      .resolves.toEqual({ data: [], nextCursor: null });
    expect(prisma.savedMessage.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        message: expect.objectContaining({ deletedAt: null }),
      }),
    }));
  });

  it("enforces link target isolation, idempotency, the 20-link cap, and hides deleted targets", async () => {
    jest.spyOn(prisma.message, "findFirst").mockResolvedValue(message as any);
    jest.spyOn(communicationAuth, "assertChannelAccess").mockResolvedValue({ id: "channel-a" } as any);
    jest.spyOn(prisma.task, "findFirst").mockResolvedValue(null);
    await expect(messageService.createMessageLink(user, "message-a", {
      targetType: "TASK",
      targetId: "other-org-task",
    })).rejects.toMatchObject({ statusCode: 404 });

    jest.spyOn(prisma.task, "findFirst").mockResolvedValue({
      id: "task-a",
      title: "Task",
      organizationId: "org-a",
      projectId: null,
    } as any);
    jest.spyOn(prisma.messageLink, "findUnique").mockResolvedValue({ id: "existing" } as any);
    jest.spyOn(prisma.messageLink, "upsert").mockResolvedValue({ id: "existing" } as any);
    await expect(messageService.createMessageLink(user, "message-a", {
      targetType: "TASK",
      targetId: "task-a",
    })).resolves.toEqual({ id: "existing" });

    jest.spyOn(prisma.messageLink, "findUnique").mockResolvedValue(null);
    jest.spyOn(prisma.messageLink, "count").mockResolvedValue(20);
    await expect(messageService.createMessageLink(user, "message-a", {
      targetType: "TASK",
      targetId: "task-a",
    })).rejects.toMatchObject({ statusCode: 409 });

    jest.spyOn(prisma.messageLink, "findMany").mockResolvedValue([{
      id: "deleted-target-link",
      messageId: "message-a",
      targetType: "TASK",
      targetId: "deleted-task",
      createdById: "user-a",
      createdAt: new Date(),
    }] as any);
    jest.spyOn(prisma.task, "findFirst").mockResolvedValue(null);
    await expect(messageService.listMessageLinks(user, "message-a")).resolves.toEqual([]);
  });
});
