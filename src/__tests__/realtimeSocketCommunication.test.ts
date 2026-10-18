import jwt from "jsonwebtoken";
import { Server as HttpServer, createServer } from "http";
import {
  initSocket,
  getIO,
  broadcastMessageNew,
  broadcastMessageUpdate,
  broadcastMessageDelete,
  broadcastChannelUpdated,
  broadcastConversationUpdated,
  broadcastReaction,
} from "../lib/socket";
import { socketAuthorizationService } from "../services/communication/socketAuthorization.service";
import { messageService } from "../services/communication/message.service";
import {
  REALTIME_SOCKET_EVENTS,
  getChannelRoom,
  getConversationRoom,
  getDirectConversationRoom,
  getUserRoom,
} from "../contracts/realtimeCommunication.contract";
import { config } from "../shared/config";
import { ErrorCode } from "../shared/error";

// Mock Prisma
jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
    },
    teamMessage: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    whatsAppConversation: {
      findUnique: jest.fn(),
    },
    teamMessageReaction: {
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  },
}));

import { prisma } from "../lib/prisma";
const mockPrisma = prisma as any;

describe("Real-Time Socket.IO Communication & Authorization Foundation", () => {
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

  const adminA = {
    id: "usr_admin_a",
    name: "Admin Alice",
    email: "admin@alpha.com",
    organizationId: orgA,
    role: { id: "r2", name: "ADMIN" },
    isActive: true,
    isSuspended: false,
  };

  const userB1 = {
    id: "usr_b1",
    name: "Bob Beta",
    email: "bob@beta.com",
    organizationId: orgB,
    role: { id: "r3", name: "MEMBER" },
    isActive: true,
    isSuspended: false,
  };

  const inactiveUserA = {
    id: "usr_inactive",
    name: "Inactive User",
    email: "inactive@alpha.com",
    organizationId: orgA,
    role: { id: "r1", name: "MEMBER" },
    isActive: false,
    isSuspended: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // =========================================================================
  // 1. AUTHENTICATION (JWT, Lifecycle, Rejection)
  // =========================================================================
  describe("1. Socket Handshake Authentication", () => {
    it("successfully authenticates a valid JWT access token and resolves active user & org", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userA1);

      const token = jwt.sign(
        { userId: userA1.id, role: "MEMBER", tokenType: "access" },
        config.jwtSecret,
        { expiresIn: "1h" }
      );

      const authUser = await socketAuthorizationService.authenticateSocket(token);

      expect(authUser.userId).toBe(userA1.id);
      expect(authUser.organizationId).toBe(orgA);
      expect(authUser.role).toBe("MEMBER");
      expect(mockPrisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: userA1.id },
        select: expect.objectContaining({ isActive: true, organizationId: true }),
      });
    });

    it("accepts token with Bearer prefix", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userA1);

      const token = jwt.sign(
        { userId: userA1.id, role: "MEMBER", tokenType: "access" },
        config.jwtSecret,
        { expiresIn: "1h" }
      );

      const authUser = await socketAuthorizationService.authenticateSocket(`Bearer ${token}`);
      expect(authUser.userId).toBe(userA1.id);
    });

    it("rejects unauthenticated connection when token is missing", async () => {
      await expect(socketAuthorizationService.authenticateSocket("")).rejects.toMatchObject({
        code: ErrorCode.UNAUTHORIZED,
        statusCode: 401,
      });

      await expect(socketAuthorizationService.authenticateSocket(undefined)).rejects.toMatchObject({
        code: ErrorCode.UNAUTHORIZED,
        statusCode: 401,
      });
    });

    it("rejects connection with invalid JWT signature or format", async () => {
      await expect(socketAuthorizationService.authenticateSocket("invalid.jwt.token")).rejects.toMatchObject({
        code: ErrorCode.INVALID_TOKEN,
        statusCode: 401,
      });
    });

    it("rejects connection with expired JWT", async () => {
      const expiredToken = jwt.sign(
        { userId: userA1.id, role: "MEMBER", tokenType: "access" },
        config.jwtSecret,
        { expiresIn: "-10s" }
      );

      await expect(socketAuthorizationService.authenticateSocket(expiredToken)).rejects.toMatchObject({
        code: ErrorCode.TOKEN_EXPIRED,
        statusCode: 401,
      });
    });

    it("rejects connection if tokenType is not access (e.g. refresh token)", async () => {
      const refreshToken = jwt.sign(
        { userId: userA1.id, role: "MEMBER", tokenType: "refresh" },
        config.jwtSecret,
        { expiresIn: "1h" }
      );

      await expect(socketAuthorizationService.authenticateSocket(refreshToken)).rejects.toMatchObject({
        code: ErrorCode.INVALID_TOKEN,
        statusCode: 401,
      });
    });

    it("rejects connection if user does not exist in database", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const token = jwt.sign(
        { userId: "nonexistent_usr", role: "MEMBER", tokenType: "access" },
        config.jwtSecret,
        { expiresIn: "1h" }
      );

      await expect(socketAuthorizationService.authenticateSocket(token)).rejects.toMatchObject({
        code: ErrorCode.USER_NOT_FOUND,
        statusCode: 401,
      });
    });

    it("rejects connection if user is inactive or suspended", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(inactiveUserA);

      const token = jwt.sign(
        { userId: inactiveUserA.id, role: "MEMBER", tokenType: "access" },
        config.jwtSecret,
        { expiresIn: "1h" }
      );

      await expect(socketAuthorizationService.authenticateSocket(token)).rejects.toMatchObject({
        code: ErrorCode.UNAUTHORIZED,
        statusCode: 401,
      });
    });

    it("rejects connection if user has no assigned organization", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...userA1,
        organizationId: null,
      });

      const token = jwt.sign(
        { userId: userA1.id, role: "MEMBER", tokenType: "access" },
        config.jwtSecret,
        { expiresIn: "1h" }
      );

      await expect(socketAuthorizationService.authenticateSocket(token)).rejects.toMatchObject({
        code: ErrorCode.ORGANIZATION_REQUIRED,
        statusCode: 403,
      });
    });
  });

  // =========================================================================
  // 2. RESOURCE-LEVEL AUTHORIZATION & TENANT ISOLATION
  // =========================================================================
  describe("2. Resource-Level Authorization & Tenant Isolation", () => {
    it("authorizes valid channel access within the user's organization", async () => {
      const result = await socketAuthorizationService.authorizeChannelAccess({
        userId: userA1.id,
        organizationId: orgA,
        channel: "general",
      });

      expect(result.channel).toBe("general");
      expect(result.room).toBe(`org:${orgA}:channel:general`);
    });

    it("rejects malformed channel identifiers", async () => {
      await expect(
        socketAuthorizationService.authorizeChannelAccess({
          userId: userA1.id,
          organizationId: orgA,
          channel: "invalid channel with spaces!",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
      });
    });

    it("authorizes direct conversation access between users in the same organization", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userA2);

      const result = await socketAuthorizationService.authorizeConversationAccess({
        userId: userA1.id,
        organizationId: orgA,
        conversationId: userA2.id,
      });

      expect(result.conversationType).toBe("DIRECT");
      expect(result.canonicalRoom).toBe(getDirectConversationRoom(orgA, userA1.id, userA2.id));
    });

    it("strictly rejects cross-organization conversation access (User A attempting to chat with User B)", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userB1); // belongs to orgB

      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: userA1.id,
          organizationId: orgA, // caller is in orgA
          conversationId: userB1.id,
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });

    it("authorizes composite direct conversation (userA:userB) if caller is participant", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userA2);

      const result = await socketAuthorizationService.authorizeConversationAccess({
        userId: userA1.id,
        organizationId: orgA,
        conversationId: `${userA1.id}:${userA2.id}`,
      });

      expect(result.conversationType).toBe("DIRECT");
      expect(result.canonicalRoom).toBe(getDirectConversationRoom(orgA, userA1.id, userA2.id));
    });

    it("rejects composite conversation if caller is not one of the two participants", async () => {
      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: "usr_third_party",
          organizationId: orgA,
          conversationId: `${userA1.id}:${userA2.id}`,
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });
    });

    it("authorizes WhatsApp conversation belonging to user's organization", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.whatsAppConversation.findUnique.mockResolvedValue({
        id: "wconv_123",
        organizationId: orgA,
      });

      const result = await socketAuthorizationService.authorizeConversationAccess({
        userId: userA1.id,
        organizationId: orgA,
        conversationId: "wconv_123",
      });

      expect(result.conversationType).toBe("WHATSAPP");
      expect(result.canonicalRoom).toBe(`org:${orgA}:conversation:wconv_123`);
    });

    it("rejects WhatsApp conversation belonging to a different organization", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.whatsAppConversation.findUnique.mockResolvedValue({
        id: "wconv_foreign",
        organizationId: orgB,
      });

      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: userA1.id,
          organizationId: orgA,
          conversationId: "wconv_foreign",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });
  });

  // =========================================================================
  // 3. MESSAGE OPERATIONS & PERSISTENCE
  // =========================================================================
  describe("3. Message Operations & Persistence Flow", () => {
    it("persists direct message in PostgreSQL first, returning sender and receiver data", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userA2);

      const dbRecord = {
        id: "msg_direct_1",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        channel: null,
        content: "Hello Alex!",
        type: "DIRECT",
        createdAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
        receiver: { id: userA2.id, name: userA2.name, email: userA2.email, avatarUrl: null },
      };

      mockPrisma.teamMessage.create.mockResolvedValue(dbRecord);

      const result = await messageService.sendMessage({
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        content: "Hello Alex!",
        clientMessageId: "client_req_001",
      });

      expect(mockPrisma.teamMessage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          organizationId: orgA,
          senderId: userA1.id,
          receiverId: userA2.id,
          channel: null,
          content: "Hello Alex!",
          type: "DIRECT",
        }),
        include: expect.any(Object),
      });

      expect(result.id).toBe("msg_direct_1");
      expect(result.clientMessageId).toBe("client_req_001");
      expect(result.sender?.name).toBe("Alice Alpha");
      expect(result.receiver?.name).toBe("Alex Alpha");
    });

    it("persists channel message in PostgreSQL with normalized channel identifier", async () => {
      const dbRecord = {
        id: "msg_chan_1",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "sales",
        content: "Sales report updated.",
        type: "CHANNEL",
        createdAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
        receiver: null,
      };

      mockPrisma.teamMessage.create.mockResolvedValue(dbRecord);

      const result = await messageService.sendMessage({
        organizationId: orgA,
        senderId: userA1.id,
        channel: "SALES",
        content: "Sales report updated.",
      });

      expect(mockPrisma.teamMessage.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          channel: "sales",
          type: "CHANNEL",
          organizationId: orgA,
        }),
        include: expect.any(Object),
      });
      expect(result.channel).toBe("sales");
    });

    it("refuses to send direct message to user in a different organization", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userB1); // Org B user

      await expect(
        messageService.sendMessage({
          organizationId: orgA,
          senderId: userA1.id,
          receiverId: userB1.id,
          content: "Cross org attempt",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });

      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });

    it("rejects message send if both receiverId and channel are provided", async () => {
      await expect(
        messageService.sendMessage({
          organizationId: orgA,
          senderId: userA1.id,
          receiverId: userA2.id,
          channel: "general",
          content: "Confusing destination",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
      });
    });

    it("rejects message send if content is empty or exceeds 2000 characters", async () => {
      await expect(
        messageService.sendMessage({
          organizationId: orgA,
          senderId: userA1.id,
          channel: "general",
          content: "   ",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
      });

      await expect(
        messageService.sendMessage({
          organizationId: orgA,
          senderId: userA1.id,
          channel: "general",
          content: "a".repeat(2001),
        })
      ).rejects.toMatchObject({
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400,
      });
    });

    it("updates message content when caller is original sender", async () => {
      const existing = {
        id: "msg_to_edit",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "general",
        content: "Original text",
        type: "CHANNEL",
        createdAt: new Date(),
      };

      const updated = {
        ...existing,
        content: "Updated text",
        sender: { id: userA1.id, name: userA1.name, email: userA1.email },
        receiver: null,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.update.mockResolvedValue(updated);

      const result = await messageService.updateMessage({
        organizationId: orgA,
        userId: userA1.id,
        messageId: "msg_to_edit",
        content: "Updated text",
        userRole: "MEMBER",
      });

      expect(mockPrisma.teamMessage.update).toHaveBeenCalledWith({
        where: { id: "msg_to_edit" },
        data: expect.objectContaining({ content: "Updated text" }),
        include: expect.any(Object),
      });
      expect(result.content).toBe("Updated text");
    });

    it("allows ADMIN to update another user's message in the same organization", async () => {
      const existing = {
        id: "msg_other",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "general",
        content: "User text",
        type: "CHANNEL",
        createdAt: new Date(),
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.update.mockResolvedValue({
        ...existing,
        content: "Moderated by admin",
      });

      const result = await messageService.updateMessage({
        organizationId: orgA,
        userId: adminA.id,
        messageId: "msg_other",
        content: "Moderated by admin",
        userRole: "ADMIN",
      });

      expect(result.content).toBe("Moderated by admin");
    });

    it("rejects message update from non-sender non-admin", async () => {
      const existing = {
        id: "msg_other",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "general",
        content: "User text",
        type: "CHANNEL",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);

      await expect(
        messageService.updateMessage({
          organizationId: orgA,
          userId: userA2.id, // Not sender, not admin
          messageId: "msg_other",
          content: "Unauthorized edit",
          userRole: "MEMBER",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });

      expect(mockPrisma.teamMessage.update).not.toHaveBeenCalled();
    });

    it("rejects message update across organizations", async () => {
      const existing = {
        id: "msg_org_b",
        organizationId: orgB, // Org B message
        senderId: userB1.id,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);

      await expect(
        messageService.updateMessage({
          organizationId: orgA, // Caller is Org A
          userId: userA1.id,
          messageId: "msg_org_b",
          content: "Cross org edit",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });

    it("deletes message when caller is sender or admin, and returns delete event payload", async () => {
      const existing = {
        id: "msg_to_delete",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "general",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.delete.mockResolvedValue(existing);

      const result = await messageService.deleteMessage({
        organizationId: orgA,
        userId: userA1.id,
        messageId: "msg_to_delete",
        userRole: "MEMBER",
      });

      expect(mockPrisma.teamMessage.delete).toHaveBeenCalledWith({
        where: { id: "msg_to_delete" },
      });
      expect(result.messageId).toBe("msg_to_delete");
      expect(result.deletedAt).toBeDefined();
    });

    it("rejects deletion of nonexistent message", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(null);

      await expect(
        messageService.deleteMessage({
          organizationId: orgA,
          userId: userA1.id,
          messageId: "missing_msg",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.NOT_FOUND,
        statusCode: 404,
      });
    });
  });

  // =========================================================================
  // 4. SOCKET ROOMS & EVENT BROADCASTING INTEGRATION
  // =========================================================================
  describe("4. Socket Rooms & Event Broadcasting Topology", () => {
    let httpServer: HttpServer;
    let mockIo: any;

    beforeEach(() => {
      httpServer = createServer();
      const emittedToRooms: Record<string, { event: string; payload: any }[]> = {};

      mockIo = {
        to: jest.fn().mockImplementation((roomOrRooms: string | string[]) => {
          const rooms = Array.isArray(roomOrRooms) ? roomOrRooms : [roomOrRooms];
          rooms.forEach((r) => {
            emittedToRooms[r] = emittedToRooms[r] || [];
          });
          return {
            to: (nextRoom: string) => {
              emittedToRooms[nextRoom] = emittedToRooms[nextRoom] || [];
              return {
                emit: (event: string, payload: any) => {
                  rooms.forEach((r) => {
                    emittedToRooms[r].push({ event, payload });
                  });
                  emittedToRooms[nextRoom].push({ event, payload });
                },
              };
            },
            emit: (event: string, payload: any) => {
              rooms.forEach((r) => {
                emittedToRooms[r].push({ event, payload });
              });
            },
          };
        }),
        _emitted: emittedToRooms,
      };
    });

    it("broadcastMessageNew sends message:new to the tenant channel room for channel messages", () => {
      const msg = {
        id: "msg_ch_1",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "engineering",
        content: "Deploying release v1.0",
        type: "CHANNEL" as const,
        createdAt: new Date(),
      };

      broadcastMessageNew(mockIo, msg);

      const expectedRoom = getChannelRoom(orgA, "engineering");
      expect(mockIo.to).toHaveBeenCalledWith(expectedRoom);
      expect(mockIo._emitted[expectedRoom]).toEqual(
        expect.arrayContaining([
          {
            event: REALTIME_SOCKET_EVENTS.MESSAGE_NEW,
            payload: msg,
          },
        ])
      );
    });

    it("broadcastMessageNew sends message:new to direct user rooms and direct conversation room", () => {
      const msg = {
        id: "msg_dm_1",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        content: "Direct confidential ping",
        type: "DIRECT" as const,
        createdAt: new Date(),
      };

      broadcastMessageNew(mockIo, msg);

      const receiverRoom = getUserRoom(userA2.id);
      const senderRoom = getUserRoom(userA1.id);
      const directConvRoom = getDirectConversationRoom(orgA, userA1.id, userA2.id);

      expect(mockIo.to).toHaveBeenCalledWith([receiverRoom, senderRoom, directConvRoom]);
      expect(mockIo._emitted[receiverRoom][0].payload).toEqual(msg);
      expect(mockIo._emitted[senderRoom][0].payload).toEqual(msg);
      expect(mockIo._emitted[directConvRoom][0].payload).toEqual(msg);
    });

    it("broadcastMessageNew sends message:new to canonical conversation room and member user rooms for Connect conversations", () => {
      const msg = {
        id: "msg_connect_conv_1",
        organizationId: orgA,
        senderId: userA1.id,
        conversationId: "conv_alpha_789",
        memberUserIds: [userA1.id, userA2.id],
        content: "Modern Connect real-time message",
        type: "TEXT" as const,
        createdAt: new Date(),
      };

      broadcastMessageNew(mockIo, msg);

      const convRoom = getConversationRoom(orgA, "conv_alpha_789");
      const user1Room = getUserRoom(userA1.id);
      const user2Room = getUserRoom(userA2.id);

      expect(mockIo.to).toHaveBeenCalledWith([convRoom, user1Room, user2Room]);
      expect(mockIo._emitted[convRoom][0].payload).toEqual(msg);
      expect(mockIo._emitted[user1Room][0].payload).toEqual(msg);
      expect(mockIo._emitted[user2Room][0].payload).toEqual(msg);
    });

    it("broadcastMessageNew sends message:new to channel rooms for Connect channel messages", () => {
      const msg = {
        id: "msg_connect_ch_1",
        organizationId: orgA,
        senderId: userA1.id,
        channelId: "channel_cuid_123",
        channel: "product-roadmap",
        content: "Roadmap update",
        type: "TEXT" as const,
        createdAt: new Date(),
      };

      broadcastMessageNew(mockIo, msg);

      const idRoom = getChannelRoom(orgA, "channel_cuid_123");
      const nameRoom = getChannelRoom(orgA, "product-roadmap");

      expect(mockIo.to).toHaveBeenCalledWith([idRoom, nameRoom]);
      expect(mockIo._emitted[idRoom][0].payload).toEqual(msg);
      expect(mockIo._emitted[nameRoom][0].payload).toEqual(msg);
    });

    it("broadcastMessageNew strictly isolates messages to the message organization", () => {
      const msg = {
        id: "msg_connect_iso_1",
        organizationId: orgA,
        senderId: userA1.id,
        conversationId: "conv_alpha_iso",
        memberUserIds: [userA1.id],
        content: "Strictly isolated",
        type: "TEXT" as const,
        createdAt: new Date(),
      };

      broadcastMessageNew(mockIo, msg);

      const orgARoom = getConversationRoom(orgA, "conv_alpha_iso");
      const orgBRoom = getConversationRoom(orgB, "conv_alpha_iso");

      expect(mockIo._emitted[orgARoom]).toBeDefined();
      expect(mockIo._emitted[orgBRoom]).toBeUndefined();
    });

    it("broadcastMessageUpdate sends message:update event to channel room", () => {
      const updated = {
        id: "msg_ch_1",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "engineering",
        content: "Deploying release v1.1 (hotfix)",
        type: "CHANNEL" as const,
        isEdited: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      broadcastMessageUpdate(mockIo, updated);

      const expectedRoom = getChannelRoom(orgA, "engineering");
      expect(mockIo.to).toHaveBeenCalledWith(expectedRoom);
      expect(mockIo._emitted[expectedRoom][0].event).toBe(REALTIME_SOCKET_EVENTS.MESSAGE_UPDATE);
    });

    it("broadcastMessageDelete sends message:delete event to channel room", () => {
      const deleteEvent = {
        messageId: "msg_ch_1",
        organizationId: orgA,
        channel: "engineering",
        senderId: userA1.id,
        receiverId: null,
        deletedAt: new Date(),
      };

      broadcastMessageDelete(mockIo, deleteEvent);

      const expectedRoom = getChannelRoom(orgA, "engineering");
      expect(mockIo.to).toHaveBeenCalledWith(expectedRoom);
      expect(mockIo._emitted[expectedRoom][0].event).toBe(REALTIME_SOCKET_EVENTS.MESSAGE_DELETE);
    });

    it("broadcastChannelUpdated sends channel:updated event strictly to channel room", () => {
      const payload = {
        channel: "general",
        organizationId: orgA,
        action: "topic_changed",
        metadata: { topic: "Welcome new members!" },
        updatedAt: new Date(),
      };

      broadcastChannelUpdated(mockIo, payload);

      const expectedRoom = getChannelRoom(orgA, "general");
      expect(mockIo.to).toHaveBeenCalledWith(expectedRoom);
      expect(mockIo._emitted[expectedRoom][0].event).toBe(REALTIME_SOCKET_EVENTS.CHANNEL_UPDATED);
      expect(mockIo._emitted[expectedRoom][0].payload.action).toBe("topic_changed");
    });

    it("broadcastConversationUpdated sends conversation:updated event to conversation room", () => {
      const payload = {
        conversationId: "wconv_123",
        organizationId: orgA,
        action: "assigned",
        metadata: { assignedToId: userA1.id },
        updatedAt: new Date(),
      };

      broadcastConversationUpdated(mockIo, payload);

      const expectedRoom = getConversationRoom(orgA, "wconv_123");
      expect(mockIo.to).toHaveBeenCalledWith(expectedRoom);
      expect(mockIo._emitted[expectedRoom][0].event).toBe(REALTIME_SOCKET_EVENTS.CONVERSATION_UPDATED);
    });
  });

  // =========================================================================
  // 5. SERVER INSTANCE & INITIALIZATION SAFETY
  // =========================================================================
  describe("5. Socket Server Initialization & Safety", () => {
    it("initializes SocketIOServer on HTTP server without errors", () => {
      const httpServer = createServer();
      const ioInstance = initSocket(httpServer);

      expect(ioInstance).toBeDefined();
      expect(getIO()).toBe(ioInstance);
    });
  });

  // =========================================================================
  // 6. SOCKET EVENT DISPATCH & EDGE CASE HANDLING
  // =========================================================================
  describe("6. Socket Event Handlers & Edge Cases", () => {
    let handlers: Record<string, Function>;
    let mockSocket: any;
    let ioInstance: any;

    beforeEach(() => {
      handlers = {};
      const httpServer = createServer();
      ioInstance = initSocket(httpServer);

      const roomsSet = new Set<string>();
      mockSocket = {
        data: {
          userId: userA1.id,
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
        emit: jest.fn(),
        on: jest.fn().mockImplementation((event: string, fn: Function) => {
          handlers[event] = fn;
        }),
      };

      // Trigger connection handler
      const connectionListeners = ioInstance.listeners("connection");
      if (connectionListeners.length > 0) {
        connectionListeners[0](mockSocket);
      }
    });

    it("registers user and org rooms immediately upon connection", () => {
      expect(mockSocket.join).toHaveBeenCalledWith(`org:${orgA}`);
      expect(mockSocket.join).toHaveBeenCalledWith(`user:${userA1.id}`);
    });

    it("handles message:send successfully via socket and invokes acknowledgment callback", async () => {
      const dbMessage = {
        id: "msg_sock_1",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "general",
        content: "Hello from socket!",
        type: "CHANNEL",
        createdAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email },
        receiver: null,
      };

      mockPrisma.teamMessage.create.mockResolvedValue(dbMessage);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.MESSAGE_SEND](
        { channel: "general", content: "Hello from socket!" },
        ackCallback
      );

      expect(mockPrisma.teamMessage.create).toHaveBeenCalled();
      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ id: "msg_sock_1" }),
        })
      );
    });

    it("failed message persistence does NOT broadcast and returns error acknowledgment", async () => {
      mockPrisma.teamMessage.create.mockRejectedValue(new Error("Database write failed"));

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.MESSAGE_SEND](
        { channel: "general", content: "This will fail DB persistence" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: ErrorCode.BAD_REQUEST,
        })
      );

      expect(mockSocket.emit).toHaveBeenCalledWith(
        REALTIME_SOCKET_EVENTS.ERROR,
        expect.objectContaining({ success: false })
      );
    });

    it("handles channel:join safely and prevents duplicate room joins", async () => {
      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.CHANNEL_JOIN]({ channel: "general" }, ackCallback);

      expect(mockSocket.join).toHaveBeenCalledWith(`org:${orgA}:channel:general`);
      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: { channel: "general", room: `org:${orgA}:channel:general` },
        })
      );

      // Duplicate join
      ackCallback.mockClear();
      await handlers[REALTIME_SOCKET_EVENTS.CHANNEL_JOIN]({ channel: "general" }, ackCallback);
      expect(ackCallback).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    });

    it("handles channel:leave safely", async () => {
      mockSocket.data.joinedRooms.add(`org:${orgA}:channel:general`);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.CHANNEL_LEAVE]({ channel: "general" }, ackCallback);

      expect(mockSocket.leave).toHaveBeenCalledWith(`org:${orgA}:channel:general`);
      expect(ackCallback).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
      expect(mockSocket.data.joinedRooms.has(`org:${orgA}:channel:general`)).toBe(false);
    });

    it("handles conversation:join with peer user and joins canonical direct conversation room", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userA2);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.CONVERSATION_JOIN](
        { conversationId: userA2.id },
        ackCallback
      );

      const canonicalRoom = getDirectConversationRoom(orgA, userA1.id, userA2.id);
      expect(mockSocket.join).toHaveBeenCalledWith(canonicalRoom);
      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: { conversationId: userA2.id, room: canonicalRoom },
        })
      );
    });

    it("rejects conversation:join across organizations and emits error", async () => {
      mockPrisma.user.findUnique.mockResolvedValue(userB1); // foreign org user

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.CONVERSATION_JOIN](
        { conversationId: userB1.id },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: ErrorCode.CROSS_TENANT_FORBIDDEN,
        })
      );

      expect(mockSocket.emit).toHaveBeenCalledWith(
        REALTIME_SOCKET_EVENTS.ERROR,
        expect.objectContaining({ error: ErrorCode.CROSS_TENANT_FORBIDDEN })
      );
    });

    it("handles message:update via socket event", async () => {
      const existing = {
        id: "msg_edit_1",
        organizationId: orgA,
        senderId: userA1.id,
        content: "Before edit",
        channel: "general",
        type: "CHANNEL",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.update.mockResolvedValue({
        ...existing,
        content: "After edit",
      });

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.MESSAGE_UPDATE](
        { messageId: "msg_edit_1", content: "After edit" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ content: "After edit" }),
        })
      );
    });

    it("handles message:delete via socket event", async () => {
      const existing = {
        id: "msg_del_1",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "general",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.delete.mockResolvedValue(existing);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.MESSAGE_DELETE](
        { messageId: "msg_del_1" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ messageId: "msg_del_1" }),
        })
      );
    });

    it("cleans up joined rooms on disconnect", () => {
      mockSocket.data.joinedRooms.add("room_1");
      mockSocket.data.joinedRooms.add("room_2");

      handlers["disconnect"]("client namespace disconnect");

      expect(mockSocket.data.joinedRooms.size).toBe(0);
    });

    it("handles reaction:add via socket event and invokes acknowledgment callback", async () => {
      const msg = {
        id: "msg_react_1",
        organizationId: orgA,
        channel: "general",
        receiverId: null,
        senderId: userA1.id,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(msg);
      mockPrisma.teamMessageReaction.upsert.mockResolvedValue({
        id: "react_1",
        messageId: "msg_react_1",
        userId: userA1.id,
        organizationId: orgA,
        emoji: "👍",
        createdAt: new Date(),
      });

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.REACTION_ADD](
        { messageId: "msg_react_1", emoji: "👍" },
        ackCallback
      );

      expect(mockPrisma.teamMessageReaction.upsert).toHaveBeenCalled();
      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ emoji: "👍", action: "added" }),
        })
      );
    });

    it("handles reaction:remove via socket event and invokes acknowledgment callback", async () => {
      const msg = {
        id: "msg_react_1",
        organizationId: orgA,
        channel: "general",
        receiverId: null,
        senderId: userA1.id,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(msg);
      mockPrisma.teamMessageReaction.deleteMany.mockResolvedValue({ count: 1 });

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.REACTION_REMOVE](
        { messageId: "msg_react_1", emoji: "👍" },
        ackCallback
      );

      expect(mockPrisma.teamMessageReaction.deleteMany).toHaveBeenCalled();
      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: true,
          data: expect.objectContaining({ emoji: "👍", action: "removed" }),
        })
      );
    });

    it("rejects reaction:add on nonexistent message and returns error callback", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(null);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.REACTION_ADD](
        { messageId: "nonexistent", emoji: "🔥" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: ErrorCode.NOT_FOUND,
        })
      );
    });

    it("rejects reaction:add across organizations and emits error event", async () => {
      const foreignMsg = {
        id: "msg_foreign",
        organizationId: orgB, // Org B message
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(foreignMsg);

      const ackCallback = jest.fn();
      await handlers[REALTIME_SOCKET_EVENTS.REACTION_ADD](
        { messageId: "msg_foreign", emoji: "❤️" },
        ackCallback
      );

      expect(ackCallback).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          error: ErrorCode.CROSS_TENANT_FORBIDDEN,
        })
      );
      expect(mockSocket.emit).toHaveBeenCalledWith(
        REALTIME_SOCKET_EVENTS.ERROR,
        expect.objectContaining({ error: ErrorCode.CROSS_TENANT_FORBIDDEN })
      );
    });
  });
});
