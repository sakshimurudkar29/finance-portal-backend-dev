import { Request, Response, NextFunction } from "express";
import {
  sendCommunicationMessage,
  sendCommunicationReply,
} from "../controllers/communication.controller";
import { messageService } from "../services/communication/message.service";
import * as socketModule from "../lib/socket";

jest.mock("../services/communication/message.service", () => ({
  messageService: {
    sendMessage: jest.fn(),
    sendReply: jest.fn(),
  },
}));

jest.mock("../lib/socket", () => {
  const actual = jest.requireActual("../lib/socket");
  return {
    ...actual,
    getIO: jest.fn(),
    broadcastMessageNew: jest.fn(),
  };
});

describe("Communication Controller Real-Time Broadcasting", () => {
  let mockReq: Partial<Request>;
  let mockRes: Partial<Response>;
  let mockNext: NextFunction;
  let mockIo: any;

  beforeEach(() => {
    jest.clearAllMocks();

    mockIo = {
      to: jest.fn().mockReturnThis(),
      emit: jest.fn(),
    };
    (socketModule.getIO as jest.Mock).mockReturnValue(mockIo);

    mockReq = {
      user: {
        userId: "user_sender_1",
        organizationId: "org_alpha_123",
        role: "MEMBER",
        id: "user_sender_1",
      } as any,
      body: {},
      params: {},
    };

    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };

    mockNext = jest.fn();
  });

  describe("sendCommunicationMessage", () => {
    it("successfully persists message and triggers broadcastMessageNew with persisted message payload", async () => {
      const persistedMessage = {
        id: "msg_123",
        organizationId: "org_alpha_123",
        senderId: "user_sender_1",
        conversationId: "conv_456",
        content: "Hello real-time!",
        type: "TEXT",
        createdAt: new Date().toISOString(),
      };

      (messageService.sendMessage as jest.Mock).mockResolvedValue(persistedMessage);

      mockReq.body = {
        conversationId: "conv_456",
        content: "Hello real-time!",
      };

      await sendCommunicationMessage(mockReq as Request, mockRes as Response, mockNext);

      expect(messageService.sendMessage).toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(persistedMessage);

      // Verify real-time Socket.IO broadcast was triggered
      expect(socketModule.getIO).toHaveBeenCalled();
      expect(socketModule.broadcastMessageNew).toHaveBeenCalledWith(mockIo, persistedMessage);
      expect(mockNext).not.toHaveBeenCalled();
    });

    it("does NOT trigger broadcastMessageNew if message persistence fails", async () => {
      const dbError = new Error("Database constraint violation");
      (messageService.sendMessage as jest.Mock).mockRejectedValue(dbError);

      mockReq.body = {
        conversationId: "conv_456",
        content: "Hello fail!",
      };

      await sendCommunicationMessage(mockReq as Request, mockRes as Response, mockNext);

      expect(messageService.sendMessage).toHaveBeenCalled();
      expect(socketModule.broadcastMessageNew).not.toHaveBeenCalled();
      expect(mockNext).toHaveBeenCalledWith(dbError);
    });
  });

  describe("sendCommunicationReply", () => {
    it("successfully persists thread reply and triggers broadcastMessageNew", async () => {
      const persistedReply = {
        id: "reply_789",
        organizationId: "org_alpha_123",
        senderId: "user_sender_1",
        conversationId: "conv_456",
        parentMessageId: "msg_123",
        content: "Thread reply real-time!",
        type: "TEXT",
        createdAt: new Date().toISOString(),
      };

      (messageService.sendReply as jest.Mock).mockResolvedValue(persistedReply);

      mockReq.params = { messageId: "msg_123" };
      mockReq.body = {
        content: "Thread reply real-time!",
      };

      await sendCommunicationReply(mockReq as Request, mockRes as Response, mockNext);

      expect(messageService.sendReply).toHaveBeenCalled();
      expect(mockRes.status).toHaveBeenCalledWith(201);
      expect(mockRes.json).toHaveBeenCalledWith(persistedReply);

      expect(socketModule.broadcastMessageNew).toHaveBeenCalledWith(mockIo, persistedReply);
      expect(mockNext).not.toHaveBeenCalled();
    });
  });
});
