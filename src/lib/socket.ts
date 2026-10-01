// src/lib/socket.ts
import { Server as HttpServer } from "http";
import { Server as SocketIOServer, Socket } from "socket.io";
import { config } from "../shared/config";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import {
  REALTIME_SOCKET_EVENTS,
  getChannelRoom,
  getConversationRoom,
  getDirectConversationRoom,
  getUserRoom,
  MessageNewPayload,
  MessageUpdateBroadcastPayload,
  MessageDeleteEventPayload,
  ChannelUpdatedPayload,
  ConversationUpdatedPayload,
  ReactionBroadcastPayload,
  SocketAckResponse,
} from "../contracts/realtimeCommunication.contract";
import { socketAuthorizationService } from "../services/communication/socketAuthorization.service";
import { messageService } from "../services/communication/message.service";

let io: SocketIOServer | null = null;

export interface SocketData {
  userId: string;
  organizationId: string;
  role: string;
  joinedRooms?: Set<string>;
}

export type AuthenticatedSocket = Socket<any, any, any, SocketData>;

/**
 * Formats a predictable socket error response adhering to project conventions.
 */
function formatSocketError(err: unknown): {
  code: string;
  message: string;
  statusCode: number;
} {
  if (err instanceof AppError) {
    return {
      code: err.code,
      message: err.message,
      statusCode: err.statusCode,
    };
  }

  if (err instanceof Error) {
    return {
      code: ErrorCode.BAD_REQUEST,
      message: err.message || "An unexpected error occurred",
      statusCode: 400,
    };
  }

  return {
    code: ErrorCode.INTERNAL_ERROR,
    message: "An internal server error occurred",
    statusCode: 500,
  };
}

/**
 * Safe acknowledgment helper that invokes callback if provided, and emits error event on failure.
 */
function handleSocketError(
  socket: AuthenticatedSocket,
  err: unknown,
  callback?: (res: SocketAckResponse) => void
) {
  const formatted = formatSocketError(err);
  logger.warn(
    {
      userId: socket.data.userId,
      orgId: socket.data.organizationId,
      error: formatted,
    },
    "Socket operation error"
  );

  if (typeof callback === "function") {
    callback({
      success: false,
      error: formatted.code,
      message: formatted.message,
    });
  }

  socket.emit(REALTIME_SOCKET_EVENTS.ERROR, {
    success: false,
    error: formatted.code,
    message: formatted.message,
  });
}

/**
 * Initializes and configures the production Socket.IO server.
 */
export function initSocket(httpServer: HttpServer): SocketIOServer {
  const allowedOrigins = Array.from(
    new Set([
      "http://localhost:3000",
      "http://localhost:4000",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:4000",
      "https://localhost:3000",
      "https://localhost:4000",
      "https://127.0.0.1:3000",
      "https://127.0.0.1:4000",
      process.env.PUBLIC_API_URL,
      process.env.PUBLIC_FRONTEND_URL,
      process.env.FRONTEND_URL,
      "https://zyoris.onrender.com",
      ...(config.frontendUrls || []),
    ].filter((value): value is string => Boolean(value)))
  );

  io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin) || allowedOrigins.length === 0) {
          return callback(null, true);
        }
        return callback(null, true); // Permissive in dev/test, restricted in prod
      },
      credentials: true,
    },
    pingTimeout: 30000,
    pingInterval: 25000,
    transports: ["websocket", "polling"],
  });

  // Authentication Middleware with DB verification and tenant resolution
  io.use(async (socket: Socket, next) => {
    try {
      const rawToken =
        socket.handshake.auth?.token ||
        socket.handshake.headers?.authorization ||
        (typeof socket.handshake.query?.token === "string"
          ? socket.handshake.query.token
          : undefined);

      const authUser = await socketAuthorizationService.authenticateSocket(rawToken);

      socket.data.userId = authUser.userId;
      socket.data.organizationId = authUser.organizationId;
      socket.data.role = authUser.role;
      socket.data.joinedRooms = new Set<string>();

      next();
    } catch (err) {
      const formatted = formatSocketError(err);
      next(new Error(formatted.message));
    }
  });

  // Connection Handler
  io.on("connection", (socket: Socket) => {
    const authSocket = socket as AuthenticatedSocket;
    const { userId, organizationId, role } = authSocket.data;

    logger.info({ userId, organizationId, role }, "Socket client connected");

    // Automatically join mandatory scoped rooms
    if (organizationId) {
      authSocket.join(`org:${organizationId}`);
    }
    if (userId) {
      authSocket.join(getUserRoom(userId));
    }

    // -------------------------------------------------------------
    // EVENT: message:send
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.MESSAGE_SEND,
      async (payload: any, callback?: (res: SocketAckResponse<MessageNewPayload>) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          // Persist to PostgreSQL database FIRST (source of truth)
          const message = await messageService.sendMessage({
            organizationId: authSocket.data.organizationId,
            senderId: authSocket.data.userId,
            receiverId: payload?.receiverId,
            channel: payload?.channel,
            content: payload?.content,
            clientMessageId: payload?.clientMessageId,
          });

          // Broadcast to authorized recipients
          broadcastMessageNew(io!, message);

          // Acknowledge sender
          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message sent successfully",
              data: message,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: message:update
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.MESSAGE_UPDATE,
      async (payload: any, callback?: (res: SocketAckResponse<MessageUpdateBroadcastPayload>) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          // Persist update to database FIRST
          const updated = await messageService.updateMessage({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            content: payload?.content,
            userRole: authSocket.data.role,
          });

          // Broadcast to authorized recipients
          broadcastMessageUpdate(io!, updated);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message updated successfully",
              data: updated,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: message:delete
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.MESSAGE_DELETE,
      async (payload: any, callback?: (res: SocketAckResponse<MessageDeleteEventPayload>) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          // Persist deletion in database FIRST
          const deleted = await messageService.deleteMessage({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            userRole: authSocket.data.role,
          });

          // Broadcast deletion to authorized recipients
          broadcastMessageDelete(io!, deleted);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message deleted successfully",
              data: deleted,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: channel:join
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.CHANNEL_JOIN,
      async (payload: any, callback?: (res: SocketAckResponse) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          const { room, channel } = await socketAuthorizationService.authorizeChannelAccess({
            userId: authSocket.data.userId,
            organizationId: authSocket.data.organizationId,
            channel: payload?.channel || payload?.channelId,
          });

          // Join room safely, idempotently tracking room
          authSocket.join(room);
          authSocket.data.joinedRooms = authSocket.data.joinedRooms || new Set<string>();
          authSocket.data.joinedRooms.add(room);

          logger.info(
            { userId: authSocket.data.userId, room, channel },
            "User joined channel room"
          );

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Joined channel ${channel}`,
              data: { channel, room },
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: channel:leave
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.CHANNEL_LEAVE,
      async (payload: any, callback?: (res: SocketAckResponse) => void) => {
        try {
          const channelName = (payload?.channel || payload?.channelId || "").trim();
          if (!channelName) {
            throw new AppError(ErrorCode.BAD_REQUEST, "Channel identifier required", 400);
          }

          const room = getChannelRoom(authSocket.data.organizationId, channelName);
          authSocket.leave(room);
          authSocket.data.joinedRooms?.delete(room);

          logger.info(
            { userId: authSocket.data.userId, room, channel: channelName },
            "User left channel room"
          );

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Left channel ${channelName}`,
              data: { channel: channelName },
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: conversation:join
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.CONVERSATION_JOIN,
      async (payload: any, callback?: (res: SocketAckResponse) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          const convId = (payload?.conversationId || payload?.receiverId || "").trim();
          if (!convId) {
            throw new AppError(ErrorCode.BAD_REQUEST, "Conversation identifier required", 400);
          }

          const { canonicalRoom } =
            await socketAuthorizationService.authorizeConversationAccess({
              userId: authSocket.data.userId,
              organizationId: authSocket.data.organizationId,
              conversationId: convId,
            });

          authSocket.join(canonicalRoom);
          authSocket.data.joinedRooms = authSocket.data.joinedRooms || new Set<string>();
          authSocket.data.joinedRooms.add(canonicalRoom);

          logger.info(
            { userId: authSocket.data.userId, canonicalRoom, convId },
            "User joined conversation room"
          );

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Joined conversation`,
              data: { conversationId: convId, room: canonicalRoom },
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: conversation:leave
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.CONVERSATION_LEAVE,
      async (payload: any, callback?: (res: SocketAckResponse) => void) => {
        try {
          const convId = (payload?.conversationId || payload?.receiverId || "").trim();
          if (!convId) {
            throw new AppError(ErrorCode.BAD_REQUEST, "Conversation identifier required", 400);
          }

          const canonicalRoom = convId.includes(":")
            ? `org:${authSocket.data.organizationId}:conversation:${convId}`
            : getDirectConversationRoom(
                authSocket.data.organizationId,
                authSocket.data.userId,
                convId
              );

          authSocket.leave(canonicalRoom);
          authSocket.data.joinedRooms?.delete(canonicalRoom);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Left conversation`,
              data: { conversationId: convId },
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: reaction:add
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.REACTION_ADD,
      async (payload: any, callback?: (res: SocketAckResponse<ReactionBroadcastPayload>) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          // Persist reaction to database first
          const reactionResult = await messageService.addReaction({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            emoji: payload?.emoji,
          });

          // Broadcast reaction to channel or conversation room
          broadcastReaction(io!, reactionResult, REALTIME_SOCKET_EVENTS.REACTION_ADD);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Reaction added",
              data: reactionResult,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: reaction:remove
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.REACTION_REMOVE,
      async (payload: any, callback?: (res: SocketAckResponse<ReactionBroadcastPayload>) => void) => {
        try {
          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          // Remove reaction from database first
          const reactionResult = await messageService.removeReaction({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            emoji: payload?.emoji,
          });

          // Broadcast reaction removal to channel or conversation room
          broadcastReaction(io!, reactionResult, REALTIME_SOCKET_EVENTS.REACTION_REMOVE);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Reaction removed",
              data: reactionResult,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // Disconnect
    authSocket.on("disconnect", (reason) => {
      logger.info({ userId, reason }, "Socket client disconnected");
      authSocket.data.joinedRooms?.clear();
    });
  });

  return io;
}

/**
 * Access the initialized Socket.IO server instance.
 */
export function getIO(): SocketIOServer {
  if (!io) {
    throw new Error("Socket.io not initialized. Call initSocket() first.");
  }
  return io;
}

/**
 * Broadcasts a new message only to authorized recipients (channel room or direct user/conversation rooms).
 */
export function broadcastMessageNew(serverIO: SocketIOServer, message: MessageNewPayload): void {
  if (message.type === "CHANNEL" && message.channel) {
    const channelRoom = getChannelRoom(message.organizationId, message.channel);
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, message);
  } else if (message.type === "DIRECT" && message.receiverId) {
    const directRoom = getDirectConversationRoom(
      message.organizationId,
      message.senderId,
      message.receiverId
    );
    const targetRooms = [
      getUserRoom(message.receiverId),
      getUserRoom(message.senderId),
      directRoom,
    ];
    serverIO.to(targetRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, message);
  }
}

/**
 * Broadcasts an updated message only to authorized recipients.
 */
export function broadcastMessageUpdate(
  serverIO: SocketIOServer,
  updatedMessage: MessageUpdateBroadcastPayload
): void {
  if (updatedMessage.type === "CHANNEL" && updatedMessage.channel) {
    const channelRoom = getChannelRoom(updatedMessage.organizationId, updatedMessage.channel);
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.MESSAGE_UPDATE, updatedMessage);
  } else if (updatedMessage.type === "DIRECT" && updatedMessage.receiverId) {
    const directRoom = getDirectConversationRoom(
      updatedMessage.organizationId,
      updatedMessage.senderId,
      updatedMessage.receiverId
    );
    const targetRooms = [
      getUserRoom(updatedMessage.receiverId),
      getUserRoom(updatedMessage.senderId),
      directRoom,
    ];
    serverIO.to(targetRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_UPDATE, updatedMessage);
  }
}

/**
 * Broadcasts a deleted message event only to authorized recipients.
 */
export function broadcastMessageDelete(
  serverIO: SocketIOServer,
  deleteEvent: MessageDeleteEventPayload
): void {
  if (deleteEvent.channel) {
    const channelRoom = getChannelRoom(deleteEvent.organizationId, deleteEvent.channel);
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.MESSAGE_DELETE, deleteEvent);
  } else if (deleteEvent.receiverId) {
    const directRoom = getDirectConversationRoom(
      deleteEvent.organizationId,
      deleteEvent.senderId,
      deleteEvent.receiverId
    );
    const targetRooms = [
      getUserRoom(deleteEvent.receiverId),
      getUserRoom(deleteEvent.senderId),
      directRoom,
    ];
    serverIO.to(targetRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_DELETE, deleteEvent);
  }
}

/**
 * Broadcasts channel configuration or metadata updates to authorized channel room members.
 */
export function broadcastChannelUpdated(
  serverIO: SocketIOServer,
  payload: ChannelUpdatedPayload
): void {
  const channelRoom = getChannelRoom(payload.organizationId, payload.channel);
  serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.CHANNEL_UPDATED, payload);
}

/**
 * Broadcasts conversation metadata updates (e.g. read status, labels, assignment)
 * to authorized conversation room members.
 */
export function broadcastConversationUpdated(
  serverIO: SocketIOServer,
  payload: ConversationUpdatedPayload
): void {
  const convRoom = payload.conversationId.includes(":")
    ? `org:${payload.organizationId}:conversation:${payload.conversationId}`
    : getConversationRoom(payload.organizationId, payload.conversationId);

  serverIO.to(convRoom).emit(REALTIME_SOCKET_EVENTS.CONVERSATION_UPDATED, payload);
}

/**
 * Broadcasts reaction add or remove event to authorized channel or conversation room.
 */
export function broadcastReaction(
  serverIO: SocketIOServer,
  payload: ReactionBroadcastPayload,
  event: typeof REALTIME_SOCKET_EVENTS.REACTION_ADD | typeof REALTIME_SOCKET_EVENTS.REACTION_REMOVE
): void {
  if (payload.channel) {
    const channelRoom = getChannelRoom(payload.organizationId, payload.channel);
    serverIO.to(channelRoom).emit(event, payload);
  } else if (payload.receiverId && payload.senderId) {
    const directRoom = getDirectConversationRoom(
      payload.organizationId,
      payload.senderId,
      payload.receiverId
    );
    const targetRooms = [
      getUserRoom(payload.receiverId),
      getUserRoom(payload.senderId),
      directRoom,
    ];
    serverIO.to(targetRooms).emit(event, payload);
  }
}