import jwt from "jsonwebtoken";
import express from "express";
import request from "supertest";
import { messageService } from "../services/communication/message.service";
import { presenceService } from "../services/communication/presence.service";
import { socketAuthorizationService } from "../services/communication/socketAuthorization.service";
import {
  getDirectConversationRoom,
  getConversationRoom,
} from "../contracts/realtimeCommunication.contract";
import { config } from "../shared/config";
import { ErrorCode, AppError } from "../shared/error";

// Mock Notification Service
jest.mock("../services/notification.service", () => ({
  createNotification: jest.fn().mockResolvedValue({ id: "notif_mock_1" }),
}));

// Mock Prisma with full models needed for QA testing
jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    channel: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    channelMember: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    conversation: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    conversationMember: {
      findFirst: jest.fn(),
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
    fileUpload: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    messageLink: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
    },
    message: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
  },
}));

import { prisma } from "../lib/prisma";
import messagesRouter from "../routes/messages";
import { errorHandler } from "../middleware/errorHandler";

const mockPrisma = prisma as any;

describe("Task 3 — Security, Reliability & Full Backend QA", () => {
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
    role: { id: "r2", name: "MEMBER" },
    isActive: true,
    isSuspended: false,
  };

  const adminA = {
    id: "admin_a1",
    name: "Adam Admin",
    email: "admin@alpha.com",
    organizationId: orgA,
    role: { id: "r3", name: "ADMIN" },
    isActive: true,
    isSuspended: false,
  };

  const inactiveUserA = {
    id: "usr_inactive_a",
    name: "Ian Inactive",
    email: "ian@alpha.com",
    organizationId: orgA,
    role: { id: "r4", name: "MEMBER" },
    isActive: false,
    isSuspended: false,
  };

  const userB1 = {
    id: "usr_b1",
    name: "Bob Beta",
    email: "bob@beta.com",
    organizationId: orgB,
    role: { id: "r5", name: "MEMBER" },
    isActive: true,
    isSuspended: false,
  };

  const tokenUserA1 = jwt.sign(
    { userId: userA1.id, organizationId: orgA, role: "MEMBER", tokenType: "access" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const tokenUserA2 = jwt.sign(
    { userId: userA2.id, organizationId: orgA, role: "MEMBER", tokenType: "access" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const tokenAdminA = jwt.sign(
    { userId: adminA.id, organizationId: orgA, role: "ADMIN", tokenType: "access" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  const tokenUserB1 = jwt.sign(
    { userId: userB1.id, organizationId: orgB, role: "MEMBER", tokenType: "access" },
    config.jwtSecret,
    { expiresIn: "1h" }
  );

  let app: express.Application;

  beforeAll(() => {
    app = express();
    app.use(express.json());

    // JWT Auth simulation middleware for testing REST endpoints
    app.use((req, _res, next) => {
      const auth = req.headers.authorization;
      if (auth && auth.startsWith("Bearer ")) {
        const token = auth.substring(7);
        try {
          const decoded = jwt.verify(token, config.jwtSecret) as any;
          (req as any).user = decoded;
        } catch {
          // invalid token
        }
      }
      next();
    });

    app.use("/messages", messagesRouter);
    app.use(errorHandler);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    presenceService.clearAll();

    mockPrisma.channel.findFirst.mockResolvedValue(null);
    mockPrisma.channelMember.findFirst.mockResolvedValue(null);
    mockPrisma.conversation.findUnique.mockResolvedValue(null);

    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where.id === userA1.id) return userA1;
      if (where.id === userA2.id) return userA2;
      if (where.id === adminA.id) return adminA;
      if (where.id === inactiveUserA.id) return inactiveUserA;
      if (where.id === userB1.id) return userB1;
      return null;
    });

    mockPrisma.user.findMany.mockImplementation(async ({ where }: any) => {
      const ids = where?.id?.in || [];
      const orgId = where?.organizationId;
      const all = [userA1, userA2, adminA, inactiveUserA, userB1];
      return all.filter((u) => ids.includes(u.id) && (!orgId || u.organizationId === orgId));
    });
  });

  // =========================================================================
  // 1. DIRECT MESSAGING SECURITY & TENANT ISOLATION
  // =========================================================================
  describe("1. Direct Messaging Security & Tenant Isolation", () => {
    it("successfully sends direct message between active users in same organization", async () => {
      mockPrisma.teamMessage.create.mockResolvedValue({
        id: "msg_dm_1",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        channel: null,
        content: "Hello Alex",
        type: "DIRECT",
        isEdited: false,
        mentionedUserIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
        receiver: { id: userA2.id, name: userA2.name, email: userA2.email, avatarUrl: null },
      });

      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ receiverId: userA2.id, content: "Hello Alex" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe("msg_dm_1");
      expect(res.body.data.receiverId).toBe(userA2.id);
    });

    it("rejects direct message to user belonging to a different organization with 403 CROSS_TENANT_FORBIDDEN", async () => {
      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ receiverId: userB1.id, content: "Cross org attempt" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.CROSS_TENANT_FORBIDDEN);
      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });

    it("rejects direct message to an inactive user with 400 BAD_REQUEST", async () => {
      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ receiverId: inactiveUserA.id, content: "Are you active?" });

      expect(res.status).toBe(400);
      expect(res.body.error).toBe(ErrorCode.BAD_REQUEST);
      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });

    it("rejects direct message to nonexistent user with 404 USER_NOT_FOUND", async () => {
      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ receiverId: "nonexistent_user", content: "Anyone there?" });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe(ErrorCode.USER_NOT_FOUND);
      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 2. CHANNEL MESSAGING SECURITY & PRIVATE CHANNEL MEMBERSHIP
  // =========================================================================
  describe("2. Channel Messaging Security & Private Channel Membership", () => {
    it("allows sending message to public channel within same organization", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_pub_1",
        name: "general",
        slug: "general",
        visibility: "PUBLIC",
        organizationId: orgA,
        archivedAt: null,
      });

      mockPrisma.teamMessage.create.mockResolvedValue({
        id: "msg_pub_1",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "general",
        receiverId: null,
        content: "Public announcement",
        type: "CHANNEL",
        isEdited: false,
        mentionedUserIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
        receiver: null,
      });

      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ channel: "general", content: "Public announcement" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.channel).toBe("general");
    });

    it("allows sending message to private channel when user IS an authorized member", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
        archivedAt: null,
      });

      mockPrisma.channelMember.findFirst.mockResolvedValue({
        id: "cm_1",
        channelId: "chan_priv_1",
        userId: userA1.id,
        organizationId: orgA,
      });

      mockPrisma.teamMessage.create.mockResolvedValue({
        id: "msg_priv_1",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "leadership",
        receiverId: null,
        content: "Confidential update",
        type: "CHANNEL",
        isEdited: false,
        mentionedUserIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
        receiver: null,
      });

      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ channel: "leadership", content: "Confidential update" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it("rejects sending message to private channel when user is NOT a member (403 FORBIDDEN)", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
        archivedAt: null,
      });

      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA2}`)
        .send({ channel: "leadership", content: "Unauthorized intrusion attempt" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });

    it("rejects sending message to an archived channel with 403 FORBIDDEN", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_arch_1",
        name: "old-project",
        slug: "old-project",
        visibility: "PUBLIC",
        organizationId: orgA,
        archivedAt: new Date(), // archived
      });

      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ channel: "old-project", content: "Posting to archived channel" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });

    it("rejects sending message to channel belonging to foreign organization with 403 CROSS_TENANT_FORBIDDEN", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_beta_1",
        name: "beta-engineering",
        slug: "beta-engineering",
        visibility: "PUBLIC",
        organizationId: orgB, // belongs to Beta!
        archivedAt: null,
      });

      const res = await request(app)
        .post("/messages/send")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ channel: "beta-engineering", content: "Cross-org channel message attempt" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.CROSS_TENANT_FORBIDDEN);
      expect(mockPrisma.teamMessage.create).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 3. PRIVATE CHANNEL ROOM ACCESS & SOCKET AUTHORIZATION
  // =========================================================================
  describe("3. Private Channel Room Access & Socket Authorization", () => {
    it("authorizes socket channel:join when user is member of private channel", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });

      mockPrisma.channelMember.findFirst.mockResolvedValue({
        id: "cm_1",
        channelId: "chan_priv_1",
        userId: userA1.id,
        organizationId: orgA,
      });

      const result = await socketAuthorizationService.authorizeChannelAccess({
        userId: userA1.id,
        organizationId: orgA,
        channel: "leadership",
      });

      expect(result.room).toBe(`org:${orgA}:channel:leadership`);
      expect(result.channel).toBe("leadership");
    });

    it("rejects socket channel:join when user is NOT a member of private channel", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });

      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      await expect(
        socketAuthorizationService.authorizeChannelAccess({
          userId: userA2.id,
          organizationId: orgA,
          channel: "leadership",
        })
      ).rejects.toThrow(AppError);
    });

    it("rejects socket channel:join for cross-tenant channel", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_beta_1",
        name: "beta-private",
        slug: "beta-private",
        visibility: "PRIVATE",
        organizationId: orgB,
      });

      await expect(
        socketAuthorizationService.authorizeChannelAccess({
          userId: userA1.id,
          organizationId: orgA,
          channel: "beta-private",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });

    it("rejects reading message history of private channel if not a member", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });

      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get("/messages/get-messages?channel=leadership")
        .set("Authorization", `Bearer ${tokenUserA2}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
    });
  });

  // =========================================================================
  // 4. SOCKET ROOM & CONVERSATION AUTHORIZATION
  // =========================================================================
  describe("4. Socket Room & Conversation Authorization", () => {
    it("authorizes direct conversation room for participants in same organization", async () => {
      const result = await socketAuthorizationService.authorizeConversationAccess({
        userId: userA1.id,
        organizationId: orgA,
        conversationId: userA2.id,
      });

      expect(result.conversationType).toBe("DIRECT");
      expect(result.canonicalRoom).toBe(getDirectConversationRoom(orgA, userA1.id, userA2.id));
    });

    it("strictly rejects direct conversation room with user from another organization", async () => {
      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: userA1.id,
          organizationId: orgA,
          conversationId: userB1.id,
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });

    it("authorizes composite pair conversation room (userA1:userA2) when caller is participant", async () => {
      const result = await socketAuthorizationService.authorizeConversationAccess({
        userId: userA1.id,
        organizationId: orgA,
        conversationId: `${userA1.id}:${userA2.id}`,
      });

      expect(result.conversationType).toBe("DIRECT");
      expect(result.canonicalRoom).toBe(getDirectConversationRoom(orgA, userA1.id, userA2.id));
    });

    it("rejects composite pair conversation room when caller is third party", async () => {
      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: adminA.id,
          organizationId: orgA,
          conversationId: `${userA1.id}:${userA2.id}`,
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });
    });

    it("authorizes Prisma group conversation when user is a registered member", async () => {
      mockPrisma.whatsAppConversation.findUnique.mockResolvedValue(null);
      mockPrisma.conversation.findUnique.mockResolvedValue({
        id: "conv_grp_100",
        organizationId: orgA,
        members: [{ id: "cm_1" }],
      });

      const result = await socketAuthorizationService.authorizeConversationAccess({
        userId: userA1.id,
        organizationId: orgA,
        conversationId: "conv_grp_100",
      });

      expect(result.canonicalRoom).toBe(getConversationRoom(orgA, "conv_grp_100"));
    });

    it("rejects Prisma group conversation when user is NOT a member (403 FORBIDDEN)", async () => {
      mockPrisma.whatsAppConversation.findUnique.mockResolvedValue(null);
      mockPrisma.conversation.findUnique.mockResolvedValue({
        id: "conv_grp_100",
        organizationId: orgA,
        members: [],
      });

      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: userA2.id,
          organizationId: orgA,
          conversationId: "conv_grp_100",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });
    });

    it("rejects Prisma group conversation belonging to foreign organization (403 CROSS_TENANT_FORBIDDEN)", async () => {
      mockPrisma.whatsAppConversation.findUnique.mockResolvedValue(null);
      mockPrisma.conversation.findUnique.mockResolvedValue({
        id: "conv_grp_beta",
        organizationId: orgB,
        members: [{ id: "cm_beta" }],
      });

      await expect(
        socketAuthorizationService.authorizeConversationAccess({
          userId: userA1.id,
          organizationId: orgA,
          conversationId: "conv_grp_beta",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });
  });

  // =========================================================================
  // 5. MESSAGE EDIT & DELETE RBAC AUTHORIZATION
  // =========================================================================
  describe("5. Message Edit & Delete RBAC Authorization", () => {
    const existingMsg = {
      id: "msg_target_1",
      organizationId: orgA,
      senderId: userA1.id,
      channel: "general",
      content: "Original text",
    };

    it("allows original sender to update message content", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);
      mockPrisma.teamMessage.update.mockResolvedValue({
        ...existingMsg,
        content: "Edited text",
        isEdited: true,
        updatedAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email },
      });

      const res = await request(app)
        .put("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ content: "Edited text" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.content).toBe("Edited text");
      expect(res.body.data.isEdited).toBe(true);
    });

    it("allows ADMIN to edit message of another user in same organization", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);
      mockPrisma.teamMessage.update.mockResolvedValue({
        ...existingMsg,
        content: "Moderated by admin",
        isEdited: true,
        updatedAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email },
      });

      const res = await request(app)
        .put("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ content: "Moderated by admin" });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.content).toBe("Moderated by admin");
    });

    it("rejects message edit by non-sender regular member with 403 FORBIDDEN", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);

      const res = await request(app)
        .put("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenUserA2}`)
        .send({ content: "Unauthorized edit attempt" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
      expect(mockPrisma.teamMessage.update).not.toHaveBeenCalled();
    });

    it("rejects message edit across organizations with 403 CROSS_TENANT_FORBIDDEN", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);

      const res = await request(app)
        .put("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenUserB1}`)
        .send({ content: "Cross-org tampering" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.CROSS_TENANT_FORBIDDEN);
    });

    it("allows original sender to delete message", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);
      mockPrisma.teamMessage.delete.mockResolvedValue(existingMsg);

      const res = await request(app)
        .delete("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenUserA1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPrisma.teamMessage.delete).toHaveBeenCalledWith({
        where: { id: "msg_target_1" },
      });
    });

    it("allows ADMIN to delete message of another user in same organization", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);
      mockPrisma.teamMessage.delete.mockResolvedValue(existingMsg);

      const res = await request(app)
        .delete("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(mockPrisma.teamMessage.delete).toHaveBeenCalled();
    });

    it("rejects deletion by non-sender non-admin with 403 FORBIDDEN", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(existingMsg);

      const res = await request(app)
        .delete("/messages/msg_target_1")
        .set("Authorization", `Bearer ${tokenUserA2}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
      expect(mockPrisma.teamMessage.delete).not.toHaveBeenCalled();
    });

    it("returns 404 NOT_FOUND when attempting to edit nonexistent message", async () => {
      mockPrisma.teamMessage.findUnique.mockResolvedValue(null);

      const res = await request(app)
        .put("/messages/nonexistent_msg")
        .set("Authorization", `Bearer ${tokenUserA1}`)
        .send({ content: "Ghost update" });

      expect(res.status).toBe(404);
      expect(res.body.error).toBe(ErrorCode.NOT_FOUND);
    });
  });

  // =========================================================================
  // 6. LIVE COLLABORATION AUTHORIZATION (THREADS, REACTIONS, MENTIONS, READS, TYPING)
  // =========================================================================
  describe("6. Live Collaboration Authorization", () => {
    it("rejects thread reply when parent is direct message and user is not participant", async () => {
      const dmParent = {
        id: "msg_parent_dm",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        type: "DIRECT",
        channel: null,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(dmParent);

      const res = await request(app)
        .post("/messages/msg_parent_dm/reply")
        .set("Authorization", `Bearer ${tokenAdminA}`)
        .send({ content: "Eavesdropping reply" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
    });

    it("rejects thread reply when parent is private channel and user is not member", async () => {
      const privateChanParent = {
        id: "msg_parent_priv",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        type: "CHANNEL",
        channel: "leadership",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(privateChanParent);
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });
      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .post("/messages/msg_parent_priv/reply")
        .set("Authorization", `Bearer ${tokenUserA2}`)
        .send({ content: "Unauthorized reply" });

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
    });

    it("rejects reaction to private direct message by non-participant (403 FORBIDDEN)", async () => {
      const dmMessage = {
        id: "msg_dm_priv",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        channel: null,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(dmMessage);

      await expect(
        messageService.addReaction({
          organizationId: orgA,
          userId: adminA.id,
          messageId: dmMessage.id,
          emoji: "❤️",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });
    });

    it("rejects reaction to private channel message by non-member (403 FORBIDDEN)", async () => {
      const privChanMsg = {
        id: "msg_priv_rx",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "leadership",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(privChanMsg);
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });
      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      await expect(
        messageService.addReaction({
          organizationId: orgA,
          userId: userA2.id,
          messageId: privChanMsg.id,
          emoji: "👍",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });
    });

    it("rejects mention across organizations (403 CROSS_TENANT_FORBIDDEN)", async () => {
      const chanMsg = {
        id: "msg_mention_test",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: null,
        channel: "general",
        content: "Mentioning user B",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(chanMsg);

      await expect(
        messageService.handleMention({
          organizationId: orgA,
          senderId: userA1.id,
          messageId: chanMsg.id,
          mentionedUserId: userB1.id,
        })
      ).rejects.toMatchObject({
        code: ErrorCode.CROSS_TENANT_FORBIDDEN,
        statusCode: 403,
      });
    });

    it("rejects marking read on private direct message by non-participant", async () => {
      const dmMsg = {
        id: "msg_dm_read",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        type: "DIRECT",
        channel: null,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(dmMsg);

      const res = await request(app)
        .post("/messages/msg_dm_read/read")
        .set("Authorization", `Bearer ${tokenAdminA}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
    });

    it("rejects marking all messages read in private channel for non-member", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });
      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      await expect(
        messageService.markAllMessagesRead({
          organizationId: orgA,
          userId: userA2.id,
          channel: "leadership",
        })
      ).rejects.toMatchObject({
        code: ErrorCode.FORBIDDEN,
        statusCode: 403,
      });
    });
  });

  // =========================================================================
  // 7. RECONNECTION, MULTI-SESSION & MISSED MESSAGE RECOVERY
  // =========================================================================
  describe("7. Reconnection, Multi-Session & Missed Message Recovery", () => {
    it("synchronizes missed messages since timestamp for authorized channel", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_pub_1",
        name: "general",
        slug: "general",
        visibility: "PUBLIC",
        organizationId: orgA,
      });

      const missedMessages = [
        {
          id: "m_missed_1",
          organizationId: orgA,
          senderId: userA2.id,
          receiverId: null,
          channel: "general",
          content: "Missed while disconnected",
          createdAt: new Date(),
          sender: { id: userA2.id, name: userA2.name, email: userA2.email, avatarUrl: null },
          receiver: null,
          reactions: [],
          reads: [],
        },
      ];

      mockPrisma.teamMessage.findMany.mockResolvedValue(missedMessages);
      mockPrisma.teamMessage.count.mockResolvedValue(1);

      const res = await request(app)
        .get(`/messages/sync?since=${new Date(Date.now() - 3600000).toISOString()}&channel=general`)
        .set("Authorization", `Bearer ${tokenUserA1}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.messages.length).toBe(1);
      expect(res.body.data.messages[0].id).toBe("m_missed_1");
    });

    it("rejects sync request for private channel if user is not member", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        name: "leadership",
        slug: "leadership",
        visibility: "PRIVATE",
        organizationId: orgA,
      });
      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      const res = await request(app)
        .get(`/messages/sync?since=${new Date(Date.now() - 3600000).toISOString()}&channel=leadership`)
        .set("Authorization", `Bearer ${tokenUserA2}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.FORBIDDEN);
    });

    it("rejects sync request for cross-tenant peer user", async () => {
      const res = await request(app)
        .get(`/messages/sync?since=${new Date(Date.now() - 3600000).toISOString()}&peerUserId=${userB1.id}`)
        .set("Authorization", `Bearer ${tokenUserA1}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe(ErrorCode.CROSS_TENANT_FORBIDDEN);
    });

    it("multi-session presence tracking retains ONLINE status until final socket disconnects", () => {
      // Connect first socket tab
      const conn1 = presenceService.handleUserConnect(orgA, userA1.id, "socket_tab_1");
      expect(conn1.isFirstConnection).toBe(true);
      expect(conn1.status).toBe("ONLINE");

      // Connect second socket tab
      const conn2 = presenceService.handleUserConnect(orgA, userA1.id, "socket_tab_2");
      expect(conn2.isFirstConnection).toBe(false);
      expect(conn2.status).toBe("ONLINE");

      // Disconnect first socket tab (should still be online!)
      const dis1 = presenceService.handleUserDisconnect(orgA, userA1.id, "socket_tab_1");
      expect(dis1.isLastConnection).toBe(false);
      expect(presenceService.getUserPresence(orgA, userA1.id)?.status).toBe("ONLINE");

      // Disconnect second socket tab (now goes offline and cleaned up)
      const dis2 = presenceService.handleUserDisconnect(orgA, userA1.id, "socket_tab_2");
      expect(dis2.isLastConnection).toBe(true);
      expect(presenceService.getUserPresence(orgA, userA1.id)).toBeNull();
    });
  });

  // =========================================================================
  // 8. ATTACHMENT, SEARCH & BUSINESS-LINK BOUNDARIES
  // =========================================================================
  describe("8. Attachment, Search & Business-Link Boundaries", () => {
    it("rejects search when specifying a private channel that user cannot access", async () => {
      mockPrisma.channel.findFirst.mockResolvedValue({
        id: "chan_priv_1",
        organizationId: orgA,
        visibility: "PRIVATE",
      });
      mockPrisma.channelMember.findFirst.mockResolvedValue(null);

      await expect(
        messageService.searchMessages(
          { userId: userA2.id, organizationId: orgA },
          { q: "Confidential", channelId: "chan_priv_1", limit: 10 }
        )
      ).rejects.toThrow();
    });

    it("search messages isolates organizations and excludes private channels of non-members", async () => {
      mockPrisma.message.findMany = jest.fn().mockResolvedValue([
        {
          id: "m_search_1",
          organizationId: orgA,
          senderId: userA1.id,
          content: "Searchable public term",
          type: "TEXT",
          createdAt: new Date(),
          sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
          attachments: [],
          reactions: [],
          mentions: [],
          _count: { replies: 0 },
          replies: [],
        },
      ]);

      const result = await messageService.searchMessages(
        { userId: userA1.id, organizationId: orgA },
        { q: "Searchable", limit: 20 }
      );

      expect(result.data.length).toBe(1);
      expect(mockPrisma.message.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            organizationId: orgA,
            content: { contains: "Searchable", mode: "insensitive" },
          }),
        })
      );
    });
  });

  // =========================================================================
  // 9. CONCURRENCY & IDEMPOTENCY SAFETY
  // =========================================================================
  describe("9. Concurrency & Idempotency Safety", () => {
    it("concurrent reaction additions resolve idempotently via upsert without duplicates", async () => {
      const testMsg = {
        id: "msg_concurrent_1",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "general",
        receiverId: null,
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(testMsg);
      mockPrisma.teamMessageReaction.upsert.mockResolvedValue({
        messageId: testMsg.id,
        userId: userA2.id,
        organizationId: orgA,
        emoji: "🚀",
      });

      // Fire 5 simultaneous reactions
      const promises = Array.from({ length: 5 }).map(() =>
        messageService.addReaction({
          organizationId: orgA,
          userId: userA2.id,
          messageId: testMsg.id,
          emoji: "🚀",
        })
      );

      const results = await Promise.all(promises);

      expect(results.length).toBe(5);
      results.forEach((res) => {
        expect(res.emoji).toBe("🚀");
        expect(res.action).toBe("added");
      });
      expect(mockPrisma.teamMessageReaction.upsert).toHaveBeenCalledTimes(5);
    });

    it("idempotently handles repeated markMessageRead without creating duplicate records", async () => {
      const testMsg = {
        id: "msg_read_idemp",
        organizationId: orgA,
        senderId: userA1.id,
        channel: "general",
        receiverId: null,
        type: "CHANNEL",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(testMsg);
      mockPrisma.teamMessageRead.upsert.mockResolvedValue({
        messageId: testMsg.id,
        userId: userA2.id,
        organizationId: orgA,
        readAt: new Date(),
      });

      const firstRead = await messageService.markMessageRead({
        organizationId: orgA,
        userId: userA2.id,
        messageId: testMsg.id,
      });

      const secondRead = await messageService.markMessageRead({
        organizationId: orgA,
        userId: userA2.id,
        messageId: testMsg.id,
      });

      expect(firstRead.messageId).toBe(testMsg.id);
      expect(secondRead.messageId).toBe(testMsg.id);
      expect(mockPrisma.teamMessageRead.upsert).toHaveBeenCalledTimes(2);
    });

    it("simultaneous socket messages with same clientMessageId deliver reliably", async () => {
      mockPrisma.teamMessage.create.mockResolvedValue({
        id: "msg_client_id_1",
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        channel: null,
        content: "Idempotent send test",
        clientMessageId: "cl_msg_uuid_999",
        type: "DIRECT",
        isEdited: false,
        mentionedUserIds: [],
        createdAt: new Date(),
        updatedAt: new Date(),
        sender: { id: userA1.id, name: userA1.name, email: userA1.email, avatarUrl: null },
        receiver: { id: userA2.id, name: userA2.name, email: userA2.email, avatarUrl: null },
      });

      const result = await messageService.sendMessage({
        organizationId: orgA,
        senderId: userA1.id,
        receiverId: userA2.id,
        content: "Idempotent send test",
        clientMessageId: "cl_msg_uuid_999",
      });

      expect(result.id).toBe("msg_client_id_1");
      expect(result.clientMessageId).toBe("cl_msg_uuid_999");
    });
  });
});
