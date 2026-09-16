// src/lib/socket.ts
import { Server as HttpServer } from "http";
import { Server as SocketIOServer } from "socket.io";
import jwt from "jsonwebtoken";
import { config } from "../shared/config";
import { logger } from "../shared/logger";

let io: SocketIOServer | null = null;

interface SocketAuthPayload {
  userId: string;
  organizationId?: string;
  role?: string;
}

export function initSocket(httpServer: HttpServer): SocketIOServer {
  io = new SocketIOServer(httpServer, {
    cors: {
      origin: "*",
      credentials: true,
    },
  });

  io.use((socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization?.replace("Bearer ", "");

      if (!token) {
        return next(new Error("Authentication required"));
      }

      const payload = jwt.verify(token, config.jwtSecret) as SocketAuthPayload;
      socket.data.userId = payload.userId;
      socket.data.organizationId = payload.organizationId;
      next();
    } catch (err) {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const { userId, organizationId } = socket.data;
    logger.info({ userId, organizationId }, "Socket connected");

    if (organizationId) {
      socket.join(`org:${organizationId}`);
    }
    if (userId) {
      socket.join(`user:${userId}`);
    }

    socket.on("disconnect", () => {
      logger.info({ userId }, "Socket disconnected");
    });
  });

  return io;
}

export function getIO(): SocketIOServer {
  if (!io) {
    throw new Error("Socket.io not initialized. Call initSocket() first.");
  }
  return io;
}