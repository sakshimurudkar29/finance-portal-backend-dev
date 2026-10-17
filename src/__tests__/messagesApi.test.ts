import express from "express";
import request from "supertest";

// Mock Socket
const mockEmit = jest.fn();
const mockTo = jest.fn().mockReturnValue({ emit: mockEmit });
jest.mock("../lib/socket", () => {
  const actual = jest.requireActual("../lib/socket");
  return {
    ...actual,
    getIO: jest.fn().mockReturnValue({
      to: mockTo,
      emit: mockEmit,
    }),
    broadcastMessageNew: jest.fn(),
    broadcastMessageUpdate: jest.fn(),
    broadcastMessageDelete: jest.fn(),
  };
});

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
import messagesRouter from "../routes/messages";
import { errorHandler } from "../middleware/errorHandler";
import {
  broadcastMessageNew,
  broadcastMessageUpdate,
  broadcastMessageDelete,
} from "../lib/socket";

const mockPrisma = prisma as any;

describe("Messages API Router Integration", () => {
  let app: express.Express;
  const testUser = {
    userId: "usr_alice",
    organizationId: "org_123",
    role: "MEMBER",
  };

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use(express.json());

    // Inject authenticated test user middleware
    app.use((req, _res, next) => {
      req.user = {
        userId: testUser.userId,
        organizationId: testUser.organizationId,
        role: testUser.role,
        tokenType: "access",
      };
      next();
    });

    app.use("/messages", messagesRouter);
    app.use(errorHandler);
  });

  describe("POST /messages/send", () => {
    it("persists channel message and triggers real-time broadcast", async () => {
      const createdMessage = {
        id: "msg_1",
        organizationId: "org_123",
        senderId: "usr_alice",
        receiverId: null,
        channel: "general",
        content: "Hello world!",
        type: "CHANNEL",
        createdAt: new Date(),
        sender: { id: "usr_alice", name: "Alice", email: "alice@test.com" },
        receiver: null,
      };

      mockPrisma.teamMessage.create.mockResolvedValue(createdMessage);

      const res = await request(app)
        .post("/messages/send")
        .send({ channel: "general", content: "Hello world!" })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe("msg_1");
      expect(mockPrisma.teamMessage.create).toHaveBeenCalled();
      expect(broadcastMessageNew).toHaveBeenCalled();
    });

    it("persists direct message and triggers real-time broadcast", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: "usr_bob",
        organizationId: "org_123",
        isActive: true,
      });

      const createdMessage = {
        id: "msg_2",
        organizationId: "org_123",
        senderId: "usr_alice",
        receiverId: "usr_bob",
        channel: null,
        content: "Private ping",
        type: "DIRECT",
        createdAt: new Date(),
        sender: { id: "usr_alice", name: "Alice", email: "alice@test.com" },
        receiver: { id: "usr_bob", name: "Bob", email: "bob@test.com" },
      };

      mockPrisma.teamMessage.create.mockResolvedValue(createdMessage);

      const res = await request(app)
        .post("/messages/send")
        .send({ receiverId: "usr_bob", content: "Private ping" })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data.id).toBe("msg_2");
      expect(broadcastMessageNew).toHaveBeenCalled();
    });

    it("returns 400 when neither receiverId nor channel is provided", async () => {
      const res = await request(app)
        .post("/messages/send")
        .send({ content: "Orphaned message" })
        .expect(400);

      expect(res.body.success).toBe(false);
    });

    it("returns 400 when content is empty", async () => {
      const res = await request(app)
        .post("/messages/send")
        .send({ channel: "general", content: "" })
        .expect(400);

      expect(res.body.success).toBe(false);
    });
  });

  describe("GET /messages/get-messages", () => {
    it("retrieves channel messages", async () => {
      const messages = [
        { id: "m1", content: "First", channel: "general" },
        { id: "m2", content: "Second", channel: "general" },
      ];

      mockPrisma.teamMessage.findMany.mockResolvedValue(messages);

      const res = await request(app)
        .get("/messages/get-messages?channel=general")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
    });

    it("retrieves direct messages with verified recipient", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        id: "usr_bob",
        organizationId: "org_123",
      });

      const messages = [{ id: "m3", content: "Direct ping", receiverId: "usr_bob" }];
      mockPrisma.teamMessage.findMany.mockResolvedValue(messages);

      const res = await request(app)
        .get("/messages/get-messages?receiverId=usr_bob")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
    });

    it("returns 400 when missing receiverId and channel", async () => {
      const res = await request(app)
        .get("/messages/get-messages")
        .expect(400);

      expect(res.body.success).toBe(false);
    });
  });

  describe("PUT /messages/:messageId", () => {
    it("updates message and broadcasts update", async () => {
      const existing = {
        id: "msg_edit_1",
        organizationId: "org_123",
        senderId: "usr_alice",
        channel: "general",
        content: "Original text",
        type: "CHANNEL",
      };

      const updated = {
        ...existing,
        content: "Revised text",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.update.mockResolvedValue(updated);

      const res = await request(app)
        .put("/messages/msg_edit_1")
        .send({ content: "Revised text" })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(broadcastMessageUpdate).toHaveBeenCalled();
    });
  });

  describe("DELETE /messages/:messageId", () => {
    it("deletes message and broadcasts deletion event", async () => {
      const existing = {
        id: "msg_del_1",
        organizationId: "org_123",
        senderId: "usr_alice",
        channel: "general",
      };

      mockPrisma.teamMessage.findUnique.mockResolvedValue(existing);
      mockPrisma.teamMessage.delete.mockResolvedValue(existing);

      const res = await request(app)
        .delete("/messages/msg_del_1")
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(broadcastMessageDelete).toHaveBeenCalled();
    });
  });
});
