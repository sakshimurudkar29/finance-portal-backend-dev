import jwt from "jsonwebtoken";
import { createServer } from "http";
import express from "express";
import request from "supertest";
import {
  initSocket,
  getIO,
  broadcastThreadReply,
  broadcastMentionNew,
  broadcastTyping,
  broadcastPresence,
  broadcastMessageRead,
} from "../lib/socket";
import { messageService } from "../services/communication/message.service";
import { presenceService } from "../services/communication/presence.service";
import { socketRateLimiter } from "../services/communication/socketRateLimiter.service";
import {
  REALTIME_SOCKET_EVENTS,
  getChannelRoom,
  getConversationRoom,
  getDirectConversationRoom,
  getUserRoom,
  getOrgRoom,
} from "../contracts/realtimeCommunication.contract";
import { config } from "../shared/config";
import { ErrorCode } from "../shared/error";

// Mock Notification Service
jest.mock("../services/notification.service", () => ({
  createNotification: jest.fn().mockResolvedValue({ id: "notif_mock_1" }),
}));

// Mock Prisma
jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    teamMessage: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    teamMessageReaction: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
    teamMessageRead: {
      upsert: jest.fn(),
      createMany: jest.fn(),
      findMany: jest.fn(),
    },
    whatsAppConversation: {
      findUnique: jest.fn(),
    },
    notificationPreference: {
      findUnique: jest.fn(),
    },
    notification: {
      create: jest.fn(),
      findMany: jest.fn(),
    },
  },
}));

import { prisma } from "../lib/prisma";
import { createNotification } from "../services/notification.service";
import messagesRouter from "../routes/messages";
import { errorHandler } from "../middleware/errorHandler";

const mockPrisma = prisma as any;
const mockCreateNotification = createNotification as jest.Mock;

describe("Task 2 — Real-Time Live Collaboration & Notification Integration", () => {
  const orgA = "org_alpha_123";
  const orgB = "org_beta_456";

  const userA1 = {
    id: "usr_a1",
    name: "Alice Alpha",
    email: "alice@alpha.com",
    organizationId: orgA,
    role: { id: "r1", name: "MEMBER" },
    isActive: true,
    isSuspended: false,
  };

  const userA2 = {
    id: "usr_a2",
    name: "Alex Alpha",
    email: "alex@alpha.com",
    organizationId: orgA,
    role: { id: "r1", name: "MEMBER" },
    isActive: true,
    isSuspended: false,
  };

  const userB1 = {
    id: "usr_b1",
    name: "Bob Beta",
    email: "bob@beta.com",
    organizationId: orgB,
    role: { id: "r2", name: "MEMBER" },
    isActive: true,
    isSuspended: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    presenceService.clearAll();
    socketRateLimiter.reset();

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === userA1.id) return userA1;
      if (where.id === userA2.id) return userA2;
      if (where.id === userB1.id) return userB1;
      return null;
    });

    mockPrisma.user.findMany.mockImplementation(async ({ where }: any) => {
      const ids = where?.id?.in || [];
      const orgId = where?.organizationId;
      const all = [userA1, userA2, userB1];
      return all.filter((u) => ids.includes(u.id) && (!orgId || u.organizationId === orgId));
    });
  });

  // =========================================================================
  // 1. THREAD REPLIES
  // =========================================================================
  describe("1. Thread Replies", () => {
    const parentMsg = {
      id: "parent_100",
      organizationId: orgA,
      senderId: userA1.id,
      receiverId: null,
      channel: "engineering",
      content: "RFC: Microservice decomposition",
      type: "CHANNEL",
      createdAt: new Date(),
    };

    it("persists thread reply with parentMessageId and notifies parent author", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(parentMsg);
      mockPrisma.teamMessage.findMany.mockResolvedValue([]); // other thread participants

      const replyRecord = {
        id: "reply_101",
        organizationId: orgA,
        senderId: userA2.id,
        receiverId: null,
        channel: "engineering",
        content: "I agree with step 2",
        parentMessageId: "parent_100",
        type: "CHANNEL",
        mentionedUserIds: [],
        createdAt: new Date(),
        sender: { id: userA2.id, name: userA2.name, email: userA2.email },
      };

      mockPrisma.teamMessage.create.mockResolvedValue(replyRecord);

      const result = await messageService.replyToThread({
        organizationId: orgA,
        senderId: userA2.id,
        parentMessageId: "parent_100",
        content: "I agree with step 2",
      });

      expect(result.id).toBe("reply_101");
      expect(result.parentMessageId).toBe("parent_100");
      expect(mockPrisma.teamMessage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          parentMessageId: "parent_100",
          content: "I agree with step 2",
          senderId: userA2.id,
          organizationId: orgA,
        }),
        include: expect.any(Object),
      });

      // Verifies notification triggered for parent author
      expect(mockCreateNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: userA1.id,
          organizationId: orgA,
          title: `New reply from ${userA2.name}`,
          action: "THREAD_REPLY",
        })
      );
    });

    it("rejects thread reply when parent message does not exist (404)", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(null);

      await expect(
        messageService.replyToThread({
          organizationId: orgA,
          senderId: userA2.id,
          parentMessageId: "nonexistent_parent",
          content: "Valid content",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.NOT_FOUND,
        statusCode: 404,
      });
    });

    it("rejects thread reply across organizations (403)", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(parentMsg); // orgA

      await expect(
        messageService.replyToThread({
          organizationId: orgB, // orgB caller
          senderId: userB1.id,
          parentMessageId: "parent_100",
          content: "Cross-tenant intrusion attempt",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });

    it("retrieves thread replies in chronological order", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(parentMsg);
      const mockReplies = [
        { id: "r1", content: "First reply", createdAt: new Date("2026-10-01T10:00:00Z") },
        { id: "r2", content: "Second reply", createdAt: new Date("2026-10-01T10:05:00Z") },
      ];
      mockPrisma.teamMessage.findMany.mockResolvedValue(mockReplies);

      const replies = await messageService.getThreadReplies({
        organizationId: orgA,
        userId: userA1.id,
        parentMessageId: "parent_100",
      });

      expect(replies).toHaveLength(2);
      expect(replies[0].id).toBe("r1");
      expect(mockPrisma.teamMessage.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            parentMessageId: "parent_100",
            organizationId: orgA,
          },
          orderBy: { createdAt: "asc" },
        })
      );
    });
  });

  // =========================================================================
  // 2. REACTIONS
  // =========================================================================
  describe("2. Reactions", () => {
    const targetMsg = {
      id: "msg_react_1",
      organizationId: orgA,
      senderId: userA1.id,
      channel: "general",
      receiverId: null,
    };

    it("adds reaction idempotently and returns broadcast payload", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(targetMsg);
      mockPrisma.teamMessageReaction.upsert.mockResolvedValue({
        id: "react_1",
        messageId: targetMsg.id,
        userId: userA2.id,
        emoji: "🚀",
        createdAt: new Date(),
      });

      const res = await messageService.addReaction({
        organizationId: orgA,
        userId: userA2.id,
        messageId: targetMsg.id,
        emoji: "🚀",
      });

      expect(res.action).toBe("added");
      expect(res.emoji).toBe("🚀");
      expect(res.messageId).toBe(targetMsg.id);
      expect(mockPrisma.teamMessageReaction.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            messageId_userId_emoji: {
              messageId: targetMsg.id,
              userId: userA2.id,
              emoji: "🚀",
            },
          },
        })
      );
    });

    it("removes reaction idempotently and returns broadcast payload", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(targetMsg);
      mockPrisma.teamMessageReaction.deleteMany.mockResolvedValue({ count: 1 });

      const res = await messageService.removeReaction({
        organizationId: orgA,
        userId: userA2.id,
        messageId: targetMsg.id,
        emoji: "🚀",
      });

      expect(res.action).toBe("removed");
      expect(res.emoji).toBe("🚀");
      expect(mockPrisma.teamMessageReaction.deleteMany).toHaveBeenCalledWith({
        where: {
          messageId: targetMsg.id,
          userId: userA2.id,
          emoji: "🚀",
          organizationId: orgA,
        },
      });
    });

    it("rejects reaction to cross-tenant message (403)", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(targetMsg); // orgA

      await expect(
        messageService.addReaction({
          organizationId: orgB,
          userId: userB1.id,
          messageId: targetMsg.id,
          emoji: "👍",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });
  });

  // =========================================================================
  // 3. MENTIONS & NOTIFICATIONS
  // =========================================================================
  describe("3. Mentions & Notifications", () => {
    const channelMsg = {
      id: "msg_mention_1",
      organizationId: orgA,
      senderId: userA1.id,
      channel: "general",
      content: "Hey @Alex check this out",
    };

    it("validates mentioned users in same organization and triggers notification", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue({
        ...channelMsg,
        sender: { id: userA1.id, name: userA1.name },
      });

      const res = await messageService.handleMention({
        organizationId: orgA,
        senderId: userA1.id,
        messageId: channelMsg.id,
        mentionedUserId: userA2.id,
      });

      expect(res.mentionedUserId).toBe(userA2.id);
      expect(mockCreateNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: userA2.id,
          organizationId: orgA,
          title: "Alice Alpha mentioned you",
        })
      );
    });

    it("rejects mention of user outside the organization (403)", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(channelMsg);

      await expect(
        messageService.handleMention({
          organizationId: orgA,
          senderId: userA1.id,
          messageId: channelMsg.id,
          mentionedUserId: userB1.id, // belongs to orgB
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });
  });

  // =========================================================================
  // 4. TYPING INDICATORS & RATE LIMITING
  // =========================================================================
  describe("4. Typing Indicators & Rate Limiting", () => {
    it("rate limits rapid successive typing events using sliding window", () => {
      // Allow 5 typing events per 5 seconds
      for (let i = 0; i < 5; i++) {
        expect(socketRateLimiter.checkRateLimit("sock_1", "typing", 5, 5000)).toBe(true);
      }
      // 6th event exceeds rate limit
      expect(socketRateLimiter.checkRateLimit("sock_1", "typing", 5, 5000)).toBe(false);
    });

    it("broadcastTyping broadcasts typing state to channel room", () => {
      const mockIo = {
        to: jest.fn().mockReturnThis(),
        emit: jest.fn(),
      } as any;

      broadcastTyping(mockIo, {
        userId: userA1.id,
        userName: userA1.name,
        channel: "general",
        isTyping: true,
        timestamp: new Date(),
        organizationId: orgA,
      });

      const channelRoom = getChannelRoom(orgA, "general");
      expect(mockIo.to).toHaveBeenCalledWith(channelRoom);
      expect(mockIo.emit).toHaveBeenCalledWith(
        REALTIME_SOCKET_EVENTS.TYPING_START,
        expect.objectContaining({
          userId: userA1.id,
          userName: userA1.name,
          isTyping: true,
        })
      );
    });

    it("broadcastTyping broadcasts typing state to direct conversation room", () => {
      const mockIo = {
        to: jest.fn().mockReturnThis(),
        emit: jest.fn(),
      } as any;

      broadcastTyping(mockIo, {
        userId: userA1.id,
        userName: userA1.name,
        peerUserId: userA2.id,
        isTyping: false,
        timestamp: new Date(),
        organizationId: orgA,
      });

      const directRoom = getDirectConversationRoom(orgA, userA1.id, userA2.id);
      expect(mockIo.to).toHaveBeenCalledWith(directRoom);
      expect(mockIo.emit).toHaveBeenCalledWith(
        REALTIME_SOCKET_EVENTS.TYPING_STOP,
        expect.objectContaining({
          userId: userA1.id,
          isTyping: false,
        })
      );
    });
  });

  // =========================================================================
  // 5. PRESENCE TRACKING
  // =========================================================================
  describe("5. Presence Tracking & Lifecycle", () => {
    it("transitions user to ONLINE on first socket connect", () => {
      const res = presenceService.handleUserConnect(orgA, userA1.id, "sock_1");

      expect(res.status).toBe("ONLINE");
      expect(res.isFirstConnection).toBe(true);
      expect(presenceService.getUserPresence(orgA, userA1.id)?.status).toBe("ONLINE");
    });

    it("maintains ONLINE status on additional socket connections", () => {
      presenceService.handleUserConnect(orgA, userA1.id, "sock_1");
      const secondConnect = presenceService.handleUserConnect(orgA, userA1.id, "sock_2");

      expect(secondConnect.isFirstConnection).toBe(false);
      expect(secondConnect.status).toBe("ONLINE");
    });

    it("transitions user to OFFLINE when last socket disconnects", () => {
      presenceService.handleUserConnect(orgA, userA1.id, "sock_1");

      const disconnect = presenceService.handleUserDisconnect(orgA, userA1.id, "sock_1");
      expect(disconnect.isLastConnection).toBe(true);
      expect(presenceService.getUserPresence(orgA, userA1.id)).toBeNull();
    });

    it("enforces tenant isolation in organization presence queries", () => {
      presenceService.handleUserConnect(orgA, userA1.id, "sock_a1");
      presenceService.handleUserConnect(orgB, userB1.id, "sock_b1");

      const orgAPresence = presenceService.getOrganizationPresence(orgA);
      expect(orgAPresence).toHaveLength(1);
      expect(orgAPresence[0].userId).toBe(userA1.id);

      const orgBPresence = presenceService.getOrganizationPresence(orgB);
      expect(orgBPresence).toHaveLength(1);
      expect(orgBPresence[0].userId).toBe(userB1.id);
    });

    it("allows user to update presence status to AWAY or BUSY", () => {
      presenceService.handleUserConnect(orgA, userA1.id, "sock_1");

      const updated = presenceService.updatePresence(
        orgA,
        userA1.id,
        "BUSY",
        "In client call"
      );

      expect(updated.status).toBe("BUSY");
      expect(updated.customStatus).toBe("In client call");
      expect(presenceService.getUserPresence(orgA, userA1.id)?.status).toBe("BUSY");
    });
  });

  // =========================================================================
  // 6. MESSAGE READ STATE & RECEIPTS
  // =========================================================================
  describe("6. Message Read State & Receipts", () => {
    const msg = {
      id: "msg_read_target",
      organizationId: orgA,
      senderId: userA1.id,
      receiverId: userA2.id,
      channel: null,
    };

    it("persists read state in teamMessageRead table and returns receipt payload", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(msg);
      mockPrisma.teamMessageRead.upsert.mockResolvedValue({
        id: "tmr_1",
        messageId: msg.id,
        userId: userA2.id,
        readAt: new Date(),
      });

      const result = await messageService.markMessageRead({
        organizationId: orgA,
        userId: userA2.id,
        messageId: msg.id,
      });

      expect(result.messageId).toBe(msg.id);
      expect(result.readerId).toBe(userA2.id);
      expect(result.readerName).toBe(userA2.name);
      expect(mockPrisma.teamMessageRead.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            messageId_userId: {
              messageId: msg.id,
              userId: userA2.id,
            },
          },
        })
      );
    });

    it("marks all unread messages as read in channel", async () => {
      const unreadMsgs = [{ id: "m1" }, { id: "m2" }, { id: "m3" }];
      mockPrisma.teamMessage.findMany.mockResolvedValue(unreadMsgs);
      mockPrisma.teamMessageRead.createMany.mockResolvedValue({ count: 3 });

      const res = await messageService.markAllMessagesRead({
        organizationId: orgA,
        userId: userA1.id,
        channel: "engineering",
      });

      expect(res.count).toBe(3);
      expect(mockPrisma.teamMessageRead.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({ messageId: "m1", userId: userA1.id }),
          expect.objectContaining({ messageId: "m2", userId: userA1.id }),
          expect.objectContaining({ messageId: "m3", userId: userA1.id }),
        ]),
        skipDuplicates: true,
      });
    });

    it("computes unread message count accurately", async () => {
      mockPrisma.teamMessage.count.mockResolvedValue(7);

      const count = await messageService.getUnreadCount({
        organizationId: orgA,
        userId: userA1.id,
        channel: "engineering",
      });

      expect(count).toBe(7);
      expect(mockPrisma.teamMessage.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgA,
            channel: "engineering",
            reads: { none: { userId: userA1.id } },
          }),
        })
      );
    });
  });

  // =========================================================================
  // 7. MISSED MESSAGE RECOVERY & SYNC
  // =========================================================================
  describe("7. Reconnect & Missed Message Recovery", () => {
    it("returns missed messages and unread counts since timestamp", async () => {
      const sinceDate = new Date("2026-10-01T00:00:00Z");
      const missedMessages = [
        {
          id: "msg_missed_1",
          organizationId: orgA,
          senderId: userA2.id,
          content: "Missed ping 1",
          channel: "engineering",
          createdAt: new Date("2026-10-01T01:00:00Z"),
          sender: { id: userA2.id, name: userA2.name, email: userA2.email },
        },
      ];

      mockPrisma.teamMessage.findMany.mockResolvedValue(missedMessages);
      mockPrisma.teamMessage.count.mockResolvedValue(1);

      const syncResult = await messageService.syncMissedMessages({
        organizationId: orgA,
        userId: userA1.id,
        since: sinceDate.toISOString(),
        channel: "engineering",
      });

      expect(syncResult.messages).toHaveLength(1);
      expect(syncResult.messages[0].id).toBe("msg_missed_1");
      expect(syncResult.unreadCount).toBe(1);
      expect(syncResult.syncedAt).toBeDefined();
    });
  });

  // =========================================================================
  // 8. REST COLLABORATION ENDPOINTS
  // =========================================================================
  describe("8. REST Collaboration Endpoints Integration", () => {
    let app: express.Express;

    beforeEach(() => {
      app = express();
      app.use(express.json());

      // Inject auth middleware
      app.use((req, _res, next) => {
        req.user = {
          userId: userA1.id,
          organizationId: orgA,
          role: "MEMBER",
          tokenType: "access",
        };
        next();
      });

      app.use("/messages", messagesRouter);
      app.use(errorHandler);
    });

    it("POST /messages/:messageId/reply replies to a thread", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue({
        id: "p1",
        organizationId: orgA,
        senderId: userA2.id,
        channel: "general",
        sender: { id: userA2.id, name: userA2.name, email: userA2.email },
        threadReplies: [],
      });
      mockPrisma.teamMessage.findMany.mockResolvedValue([]);
      mockPrisma.teamMessage.create.mockResolvedValue({
        id: "rep_1",
        organizationId: orgA,
        senderId: userA1.id,
        parentMessageId: "p1",
        content: "REST thread reply",
        channel: "general",
        createdAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email },
      });

      const res = await request(app)
        .post("/messages/p1/reply")
        .send({ content: "REST thread reply" })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe("rep_1");
    });

    it("GET /messages/:messageId/replies retrieves thread replies", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue({
        id: "p1",
        organizationId: orgA,
      });
      mockPrisma.teamMessage.findMany.mockResolvedValue([
        { id: "r1", content: "Reply 1", createdAt: new Date() },
      ]);

      const res = await request(app)
        .get("/messages/p1/replies")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
    });

    it("POST /messages/:messageId/read marks message as read", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue({
        id: "m_target",
        organizationId: orgA,
        senderId: userA2.id,
        channel: "general",
      });
      mockPrisma.teamMessageRead.upsert.mockResolvedValue({
        id: "tmr_x",
        messageId: "m_target",
        userId: userA1.id,
        readAt: new Date(),
      });

      const res = await request(app)
        .post("/messages/m_target/read")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.messageId).toBe("m_target");
    });

    it("GET /messages/unread-count returns unread count", async () => {
      mockPrisma.teamMessage.count.mockResolvedValue(5);

      const res = await request(app)
        .get("/messages/unread-count?channel=general")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.unreadCount).toBe(5);
    });

    it("GET /messages/presence returns active presence list", async () => {
      presenceService.handleUserConnect(orgA, userA1.id, "sock_1");

      const res = await request(app)
        .get("/messages/presence")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].userId).toBe(userA1.id);
    });

    it("GET /messages/sync retrieves missed messages since timestamp", async () => {
      mockPrisma.teamMessage.findMany.mockResolvedValue([]);
      mockPrisma.teamMessage.count.mockResolvedValue(0);

      const res = await request(app)
        .get("/messages/sync?since=2026-10-01T00:00:00.000Z&channel=general")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.messages).toEqual([]);
      expect(res.body.data.unreadCount).toBe(0);
    });
  });

  // =========================================================================
  // 9. SOCKET EVENT HANDLERS FOR TASK 2
  // =========================================================================
  describe("9. Socket.IO Real-Time Event Handlers for Task 2", () => {
    let handlers: Record<string, Function>;
    let mockSocket: any;
    let ioInstance: any;

    beforeEach(() => {
      handlers = {};
      const httpServer = createServer();
      ioInstance = initSocket(httpServer);

      const roomsSet = new Set<string>();
      mockSocket = {
        id: "socket_test_conn_1",
        data: {
          userId: userA1.id,
          userName: userA1.name,
          organizationId: orgA,
          role: "MEMBER",
          joinedRooms: new Set<string>(),
        },
        rooms: roomsSet,
        join: jest.fn().mockImplementation((r: string) => {
          roomsSet.add(r);
          mockSocket.data.joinedRooms.add(r);
        }),
        leave: jest.fn().mockImplementation((r: string) => {
          roomsSet.delete(r);
          mockSocket.data.joinedRooms.delete(r);
        }),
        to: jest.fn().mockReturnValue({ emit: jest.fn() }),
        emit: jest.fn(),
        on: jest.fn().mockImplementation((event: string, fn: Function) => {
          handlers[event] = fn;
        }),
      };

      const connectionListeners = ioInstance.listeners("connection");
      if (connectionListeners.length > 0) {
        connectionListeners[0](mockSocket);
      }
    });

    it("handles thread:reply socket event and acknowledges caller", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue({
        id: "p_msg",
        organizationId: orgA,
        senderId: userA2.id,
        channel: "general",
        sender: { id: userA2.id, name: userA2.name, email: userA2.email },
        threadReplies: [],
      });
      mockPrisma.teamMessage.findMany.mockResolvedValue([]);
      mockPrisma.teamMessage.create.mockResolvedValue({
        id: "sock_rep_1",
        organizationId: orgA,
        senderId: userA1.id,
        parentMessageId: "p_msg",
        channel: "general",
        content: "Socket thread reply",
        createdAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email },
      });

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.THREAD_REPLY](
        { parentMessageId: "p_msg", content: "Socket thread reply" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ id: "sock_rep_1", parentMessageId: "p_msg" }),
        })
      );
    });

    it("handles typing:start and typing:stop events with rate limiting", async () => {
      const ackStart = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.TYPING_START](
        { channel: "general" },
        ackStart
      );
      expect(ackStart).toHaveBeenCalledWith(expect.objectContaining({ success: true }));

      const ackStop = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.TYPING_STOP](
        { channel: "general" },
        ackStop
      );
      expect(ackStop).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it("handles presence:update socket event and broadcasts status", async () => {
      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.PRESENCE_UPDATE](
        { status: "AWAY", customStatus: "Stepped out for lunch" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ status: "AWAY", customStatus: "Stepped out for lunch" }),
        })
      );
      expect(presenceService.getUserPresence(orgA, userA1.id)?.status).toBe("AWAY");
    });

    it("handles message:read socket event and acknowledges caller", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue({
        id: "msg_read_via_sock",
        organizationId: orgA,
        senderId: userA2.id,
        channel: "general",
      });
      mockPrisma.teamMessageRead.upsert.mockResolvedValue({
        id: "tmr_sock",
        messageId: "msg_read_via_sock",
        userId: userA1.id,
        readAt: new Date(),
      });

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.MESSAGE_READ](
        { messageId: "msg_read_via_sock" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ messageId: "msg_read_via_sock" }),
        })
      );
    });

    it("handles recovery:sync socket event and returns sync data", async () => {
      mockPrisma.teamMessage.findMany.mockResolvedValue([]);
      mockPrisma.teamMessage.count.mockResolvedValue(0);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.RECOVERY_SYNC](
        { since: "2026-10-01T00:00:00.000Z", channel: "general" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({
            messages: [],
            unreadCount: 0,
          }),
        })
      );
    });
  });
});
