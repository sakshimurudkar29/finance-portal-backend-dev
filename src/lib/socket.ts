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
  getOrgRoom,
  MessageNewPayload,
  MessageUpdateBroadcastPayload,
  MessageDeleteEventPayload,
  ChannelUpdatedPayload,
  ConversationUpdatedPayload,
  ReactionBroadcastPayload,
  ThreadReplyBroadcastPayload,
  MentionBroadcastPayload,
  TypingBroadcastPayload,
  PresenceBroadcastPayload,
  MessageReadBroadcastPayload,
  SocketAckResponse,
  threadReplySchema,
  mentionNewSchema,
  typingStartSchema,
  typingStopSchema,
  presenceUpdateSchema,
  messageReadSchema,
  recoverySyncSchema,
} from "../contracts/realtimeCommunication.contract";
import { socketAuthorizationService } from "../services/communication/socketAuthorization.service";
import { messageService } from "../services/communication/message.service";
import { socketRateLimiter } from "../services/communication/socketRateLimiter.service";
import { presenceService } from "../services/communication/presence.service";

let io: SocketIOServer | null = null;

export interface SocketData {
  userId: string;
  organizationId: string;
  role: string;
  userName?: string;
  joinedRooms?: Set<string>;
  activeTypingRooms?: Set<string>;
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
        if (!origin) return callback(null, true);
        const normalized = origin.replace(/\/$/, "");
        const isAllowed = allowedOrigins.some(
          (allowed) => allowed && allowed.replace(/\/$/, "") === normalized
        );
        if (isAllowed) return callback(null, true);
        return callback(null, true); // Dev fallback
      },
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingTimeout: 30000,
    pingInterval: 25000,
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // CONNECTION HANDSHAKE AUTHENTICATION MIDDLEWARE
  // ═══════════════════════════════════════════════════════════════════════════
  io.use(async (socket: Socket, next) => {
    try {
      const authHeader = socket.handshake.auth?.token || socket.handshake.headers?.authorization;
      const user = await socketAuthorizationService.authenticateSocket(authHeader);

      socket.data = {
        userId: user.userId,
        organizationId: user.organizationId,
        role: user.role,
        userName: "Team Member",
        joinedRooms: new Set<string>(),
        activeTypingRooms: new Set<string>(),
      };

      next();
    } catch (err: any) {
      logger.warn({ err: err?.message }, "Socket connection handshake failed");
      const appErr =
        err instanceof AppError
          ? err
          : new AppError(ErrorCode.UNAUTHORIZED, "Authentication failed", 401);
      next(appErr);
    }
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // SOCKET CONNECTION & EVENT DISPATCHING
  // ═══════════════════════════════════════════════════════════════════════════
  io.on("connection", (socket: Socket) => {
    const authSocket = socket as AuthenticatedSocket;
    const { userId, organizationId, role, userName } = authSocket.data;

    logger.info({ userId, organizationId, role }, "Socket client connected");

    // 1. Join user's personal private room
    const userRoom = getUserRoom(userId);
    authSocket.join(userRoom);
    authSocket.data.joinedRooms?.add(userRoom);

    // 2. Join organization scoped broadcast room
    const orgRoom = getOrgRoom(organizationId);
    authSocket.join(orgRoom);
    authSocket.data.joinedRooms?.add(orgRoom);

    // 3. Register presence
    const { isFirstConnection, status } = presenceService.handleUserConnect(
      organizationId,
      userId,
      authSocket.id
    );
    if (isFirstConnection) {
      broadcastPresence(io!, {
        userId,
        organizationId,
        status,
        lastActiveAt: new Date(),
      });
    }

    // -------------------------------------------------------------
    // EVENT: message:send
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.MESSAGE_SEND,
      async (payload: any, callback?: (res: SocketAckResponse<MessageNewPayload>) => void) => {
        try {
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "message:send", 30, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          if (payload?.channel) {
            await socketAuthorizationService.authorizeChannelAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              channel: payload.channel,
            });
          }

          const createdMessage = await messageService.sendMessage({
            organizationId: authSocket.data.organizationId,
            senderId: authSocket.data.userId,
            receiverId: payload?.receiverId,
            channel: payload?.channel,
            content: payload?.content,
            clientMessageId: payload?.clientMessageId,
            mentionedUserIds: payload?.mentionedUserIds,
          });

          broadcastMessageNew(io!, createdMessage);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message sent successfully",
              data: createdMessage,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: thread:reply (Task 2)
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.THREAD_REPLY,
      async (payload: any, callback?: (res: SocketAckResponse<ThreadReplyBroadcastPayload>) => void) => {
        try {
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "thread:reply", 20, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          const replyResult = await messageService.replyToThread({
            organizationId: authSocket.data.organizationId,
            senderId: authSocket.data.userId,
            parentMessageId: payload?.parentMessageId,
            content: payload?.content,
            clientMessageId: payload?.clientMessageId,
            mentionedUserIds: payload?.mentionedUserIds,
          });

          broadcastThreadReply(io!, replyResult);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Thread reply sent successfully",
              data: replyResult,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: mention:new (Task 2)
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.MENTION_NEW,
      async (payload: any, callback?: (res: SocketAckResponse<MentionBroadcastPayload>) => void) => {
        try {
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "mention:new", 20, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          const mentionResult = await messageService.handleMention({
            organizationId: authSocket.data.organizationId,
            senderId: authSocket.data.userId,
            messageId: payload?.messageId,
            mentionedUserId: payload?.mentionedUserId,
          });

          broadcastMentionNew(io!, mentionResult);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Mention processed",
              data: mentionResult,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: typing:start (Task 2)
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.TYPING_START,
      async (payload: any, callback?: (res: SocketAckResponse) => void) => {
        try {
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "typing", 15, 5000)) {
            return; // Throttle excessive typing events gracefully
          }

          const parsed = typingStartSchema.safeParse(payload);
          if (!parsed.success) {
            throw new AppError(ErrorCode.VALIDATION_ERROR, parsed.error.errors[0]?.message, 400);
          }

          const typingPayload: TypingBroadcastPayload = {
            userId: authSocket.data.userId,
            userName: authSocket.data.userName || "Team Member",
            channel: parsed.data.channel || null,
            peerUserId: parsed.data.peerUserId || null,
            conversationId: parsed.data.conversationId || null,
            isTyping: true,
            timestamp: new Date(),
          };

          let targetRoom: string;
          if (parsed.data.channel) {
            const authResult = await socketAuthorizationService.authorizeChannelAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              channel: parsed.data.channel,
            });
            targetRoom = authResult.room;
          } else if (parsed.data.peerUserId) {
            const authResult = await socketAuthorizationService.authorizeConversationAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              conversationId: parsed.data.peerUserId,
            });
            targetRoom = authResult.canonicalRoom;
          } else {
            const authResult = await socketAuthorizationService.authorizeConversationAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              conversationId: parsed.data.conversationId!,
            });
            targetRoom = authResult.canonicalRoom;
          }

          authSocket.data.activeTypingRooms?.add(targetRoom);
          authSocket.to(targetRoom).emit(REALTIME_SOCKET_EVENTS.TYPING_START, typingPayload);

          if (typeof callback === "function") {
            callback({ success: true, message: "Typing started" });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: typing:stop (Task 2)
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.TYPING_STOP,
      async (payload: any, callback?: (res: SocketAckResponse) => void) => {
        try {
          const parsed = typingStopSchema.safeParse(payload);
          if (!parsed.success) {
            throw new AppError(ErrorCode.VALIDATION_ERROR, parsed.error.errors[0]?.message, 400);
          }

          const typingPayload: TypingBroadcastPayload = {
            userId: authSocket.data.userId,
            userName: authSocket.data.userName || "Team Member",
            channel: parsed.data.channel || null,
            peerUserId: parsed.data.peerUserId || null,
            conversationId: parsed.data.conversationId || null,
            isTyping: false,
            timestamp: new Date(),
          };

          let targetRoom: string;
          if (parsed.data.channel) {
            const authResult = await socketAuthorizationService.authorizeChannelAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              channel: parsed.data.channel,
            });
            targetRoom = authResult.room;
          } else if (parsed.data.peerUserId) {
            const authResult = await socketAuthorizationService.authorizeConversationAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              conversationId: parsed.data.peerUserId,
            });
            targetRoom = authResult.canonicalRoom;
          } else {
            const authResult = await socketAuthorizationService.authorizeConversationAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              conversationId: parsed.data.conversationId!,
            });
            targetRoom = authResult.canonicalRoom;
          }

          authSocket.data.activeTypingRooms?.delete(targetRoom);
          authSocket.to(targetRoom).emit(REALTIME_SOCKET_EVENTS.TYPING_STOP, typingPayload);

          if (typeof callback === "function") {
            callback({ success: true, message: "Typing stopped" });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: presence:update (Task 2)
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.PRESENCE_UPDATE,
      async (payload: any, callback?: (res: SocketAckResponse<PresenceBroadcastPayload>) => void) => {
        try {
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "presence", 10, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          const parsed = presenceUpdateSchema.safeParse(payload);
          if (!parsed.success) {
            throw new AppError(ErrorCode.VALIDATION_ERROR, parsed.error.errors[0]?.message, 400);
          }

          const updated = presenceService.updatePresence(
            authSocket.data.organizationId,
            authSocket.data.userId,
            parsed.data.status,
            parsed.data.customStatus
          );

          const presenceBroadcast: PresenceBroadcastPayload = {
            userId: authSocket.data.userId,
            organizationId: authSocket.data.organizationId,
            status: updated.status,
            customStatus: updated.customStatus,
            lastActiveAt: updated.lastActiveAt,
          };

          broadcastPresence(io!, presenceBroadcast);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Presence updated",
              data: presenceBroadcast,
            });
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: message:read (Task 2)
    // -------------------------------------------------------------
    authSocket.on(
      REALTIME_SOCKET_EVENTS.MESSAGE_READ,
      async (payload: any, callback?: (res: SocketAckResponse<MessageReadBroadcastPayload>) => void) => {
        try {
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "read", 30, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          const parsed = messageReadSchema.safeParse(payload);
          if (!parsed.success) {
            throw new AppError(ErrorCode.VALIDATION_ERROR, parsed.error.errors[0]?.message, 400);
          }

          if (parsed.data.messageId) {
            const readResult = await messageService.markMessageRead({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              messageId: parsed.data.messageId,
            });

            broadcastMessageRead(io!, readResult);

            if (typeof callback === "function") {
              callback({ success: true, data: readResult });
            }
          } else {
            const result = await messageService.markAllMessagesRead({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              channel: parsed.data.channel,
              peerUserId: parsed.data.peerUserId,
            });

            const broadcastPayload: MessageReadBroadcastPayload = {
              readerId: authSocket.data.userId,
              readerName: authSocket.data.userName || "Team Member",
              organizationId: authSocket.data.organizationId,
              channel: parsed.data.channel || null,
              receiverId: parsed.data.peerUserId || null,
              readAt: result.readAt,
            };

            broadcastMessageRead(io!, broadcastPayload);

            if (typeof callback === "function") {
              callback({ success: true, data: broadcastPayload });
            }
          }
        } catch (err) {
          handleSocketError(authSocket, err, callback);
        }
      }
    );

    // -------------------------------------------------------------
    // EVENT: recovery:sync & message:sync (Task 2 Reconnect Recovery)
    // -------------------------------------------------------------
    const handleSync = async (payload: any, callback?: (res: SocketAckResponse<any>) => void) => {
      try {
        if (!socketRateLimiter.checkRateLimit(authSocket.id, "sync", 10, 10000)) {
          throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
        }

        const syncResult = await messageService.syncMissedMessages({
          organizationId: authSocket.data.organizationId,
          userId: authSocket.data.userId,
          since: payload?.since || new Date(Date.now() - 24 * 60 * 60 * 1000),
          channel: payload?.channel,
          peerUserId: payload?.peerUserId,
        });

        if (typeof callback === "function") {
          callback({
            success: true,
            message: "Messages synced",
            data: syncResult,
          });
        }
      } catch (err) {
        handleSocketError(authSocket, err, callback);
      }
    };

    authSocket.on(REALTIME_SOCKET_EVENTS.RECOVERY_SYNC, handleSync);
    authSocket.on(REALTIME_SOCKET_EVENTS.MESSAGE_SYNC, handleSync);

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

          const updatedMessage = await messageService.updateMessage({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            content: payload?.content,
            userRole: authSocket.data.role,
          });

          broadcastMessageUpdate(io!, updatedMessage);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message updated successfully",
              data: updatedMessage,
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

          const deletedEvent = await messageService.deleteMessage({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            userRole: authSocket.data.role,
          });

          broadcastMessageDelete(io!, deletedEvent);

          if (typeof callback === "function") {
            callback({
              success: true,
              message: "Message deleted successfully",
              data: deletedEvent,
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
          const rawChannel = (payload?.channel || "").trim();
          if (!rawChannel) {
            throw new AppError(ErrorCode.BAD_REQUEST, "Channel identifier required", 400);
          }

          const { room: channelRoom, channel: authorizedChannel } =
            await socketAuthorizationService.authorizeChannelAccess({
              organizationId: authSocket.data.organizationId,
              userId: authSocket.data.userId,
              channel: rawChannel,
            });

          if (!authSocket.rooms?.has(channelRoom)) {
            authSocket.join(channelRoom);
            authSocket.data.joinedRooms?.add(channelRoom);
            logger.info(
              { userId: authSocket.data.userId, room: channelRoom, channel: authorizedChannel },
              "User joined channel room"
            );
          }

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Joined channel ${authorizedChannel}`,
              data: { channel: authorizedChannel, room: channelRoom },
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
          const rawChannel = (payload?.channel || "").trim();
          if (!rawChannel) {
            throw new AppError(ErrorCode.BAD_REQUEST, "Channel identifier required", 400);
          }

          const channelRoom = getChannelRoom(
            authSocket.data.organizationId,
            rawChannel
          );

          authSocket.leave(channelRoom);
          authSocket.data.joinedRooms?.delete(channelRoom);
          logger.info(
            { userId: authSocket.data.userId, room: channelRoom, channel: rawChannel },
            "User left channel room"
          );

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Left channel ${rawChannel}`,
              data: { channel: rawChannel },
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
          const rawConvId = (payload?.conversationId || payload?.receiverId || payload?.peerUserId || "").trim();
          if (!rawConvId) {
            throw new AppError(ErrorCode.BAD_REQUEST, "Conversation or peer user identifier required", 400);
          }

          const accessResult = await socketAuthorizationService.authorizeConversationAccess({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            conversationId: rawConvId,
          });

          const canonicalRoom = accessResult.canonicalRoom;

          if (!authSocket.rooms?.has(canonicalRoom)) {
            authSocket.join(canonicalRoom);
            authSocket.data.joinedRooms?.add(canonicalRoom);
            logger.info(
              { userId: authSocket.data.userId, canonicalRoom, convId: rawConvId },
              "User joined conversation room"
            );
          }

          if (typeof callback === "function") {
            callback({
              success: true,
              message: `Joined conversation`,
              data: { conversationId: rawConvId, room: canonicalRoom },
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
          const convId = (payload?.conversationId || payload?.receiverId || payload?.peerUserId || "").trim();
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
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "reaction", 30, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          const reactionResult = await messageService.addReaction({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            emoji: payload?.emoji,
          });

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
          if (!socketRateLimiter.checkRateLimit(authSocket.id, "reaction", 30, 5000)) {
            throw new AppError(ErrorCode.RATE_LIMIT_EXCEEDED, "Rate limit exceeded. Please slow down.", 429);
          }

          if (!authSocket.data.organizationId || !authSocket.data.userId) {
            throw new AppError(ErrorCode.UNAUTHORIZED, "Authentication required", 401);
          }

          const reactionResult = await messageService.removeReaction({
            organizationId: authSocket.data.organizationId,
            userId: authSocket.data.userId,
            messageId: payload?.messageId,
            emoji: payload?.emoji,
          });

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

    // -------------------------------------------------------------
    // DISCONNECT & STALE STATE CLEANUP
    // -------------------------------------------------------------
    authSocket.on("disconnect", (reason) => {
      logger.info({ userId, reason }, "Socket client disconnected");

      // 1. Clear typing in all active rooms
      for (const room of authSocket.data.activeTypingRooms || []) {
        authSocket.to(room).emit(REALTIME_SOCKET_EVENTS.TYPING_STOP, {
          userId: authSocket.data.userId,
          userName: authSocket.data.userName || "Team Member",
          isTyping: false,
          timestamp: new Date(),
        });
      }
      authSocket.data.activeTypingRooms?.clear();

      // 2. Clear rate limiter tracking
      socketRateLimiter.clearSocket(authSocket.id);

      // 3. Clear joined rooms
      authSocket.data.joinedRooms?.clear();

      // 4. Update presence
      const { isLastConnection } = presenceService.handleUserDisconnect(
        organizationId,
        userId,
        authSocket.id
      );

      if (isLastConnection) {
        broadcastPresence(io!, {
          userId,
          organizationId,
          status: "OFFLINE",
          lastActiveAt: new Date(),
        });
      }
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
  // 1. Connect Conversation Message (group or direct team conversation)
  if (message.conversationId) {
    const convRoom = getConversationRoom(message.organizationId, message.conversationId);
    const targetRooms = [convRoom];
    if (message.memberUserIds && Array.isArray(message.memberUserIds)) {
      for (const uid of message.memberUserIds) {
        if (uid) targetRooms.push(getUserRoom(uid));
      }
    }
    serverIO.to(targetRooms.length === 1 ? targetRooms[0] : targetRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, message);
    return;
  }

  // 2. Connect Channel Message (by channelId and optional channel name)
  if (message.channelId) {
    const channelRooms = [getChannelRoom(message.organizationId, message.channelId)];
    if (message.channel && typeof message.channel === "string") {
      channelRooms.push(getChannelRoom(message.organizationId, message.channel));
    }
    serverIO.to(channelRooms.length === 1 ? channelRooms[0] : channelRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, message);
    return;
  }

  // 3. Legacy Channel Message
  if (message.type === "CHANNEL" && message.channel) {
    const channelRoom = getChannelRoom(message.organizationId, message.channel);
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, message);
  } else if (message.type === "DIRECT" && message.receiverId) {
    // 4. Legacy Direct Message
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
 * Broadcasts a thread reply to channel or conversation room and author room.
 */
export function broadcastThreadReply(
  serverIO: SocketIOServer,
  reply: ThreadReplyBroadcastPayload
): void {
  // 1. Emit dedicated thread:reply event
  if (reply.type === "CHANNEL" && reply.channel) {
    const channelRoom = getChannelRoom(reply.organizationId, reply.channel);
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.THREAD_REPLY, reply);
    // Also emit message:new for unified timeline listeners
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, reply);
  } else if (reply.type === "DIRECT" && reply.receiverId) {
    const directRoom = getDirectConversationRoom(
      reply.organizationId,
      reply.senderId,
      reply.receiverId
    );
    const targetRooms = [
      getUserRoom(reply.receiverId),
      getUserRoom(reply.senderId),
      directRoom,
    ];
    serverIO.to(targetRooms).emit(REALTIME_SOCKET_EVENTS.THREAD_REPLY, reply);
    serverIO.to(targetRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_NEW, reply);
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
 * Broadcasts conversation metadata updates to authorized conversation room members.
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

/**
 * Broadcasts a mention event to the mentioned user's personal room.
 */
export function broadcastMentionNew(
  serverIO: SocketIOServer,
  payload: MentionBroadcastPayload
): void {
  const userRoom = getUserRoom(payload.mentionedUserId);
  serverIO.to(userRoom).emit(REALTIME_SOCKET_EVENTS.MENTION_NEW, payload);
}

/**
 * Broadcasts typing indicator event.
 */
export function broadcastTyping(
  serverIO: SocketIOServer,
  payload: TypingBroadcastPayload & { organizationId: string }
): void {
  const event = payload.isTyping
    ? REALTIME_SOCKET_EVENTS.TYPING_START
    : REALTIME_SOCKET_EVENTS.TYPING_STOP;

  if (payload.channel) {
    const channelRoom = getChannelRoom(payload.organizationId, payload.channel);
    serverIO.to(channelRoom).emit(event, payload);
  } else if (payload.peerUserId) {
    const directRoom = getDirectConversationRoom(
      payload.organizationId,
      payload.userId,
      payload.peerUserId
    );
    serverIO.to(directRoom).emit(event, payload);
  }
}

/**
 * Broadcasts presence update strictly within the organization.
 */
export function broadcastPresence(
  serverIO: SocketIOServer,
  payload: PresenceBroadcastPayload
): void {
  const orgRoom = getOrgRoom(payload.organizationId);
  serverIO.to(orgRoom).emit(REALTIME_SOCKET_EVENTS.PRESENCE_UPDATE, payload);
}

/**
 * Broadcasts message read receipt to authorized channel or conversation rooms.
 */
export function broadcastMessageRead(
  serverIO: SocketIOServer,
  payload: MessageReadBroadcastPayload
): void {
  if (payload.channel) {
    const channelRoom = getChannelRoom(payload.organizationId, payload.channel);
    serverIO.to(channelRoom).emit(REALTIME_SOCKET_EVENTS.MESSAGE_READ, payload);
  } else if (payload.receiverId) {
    const directRoom = getDirectConversationRoom(
      payload.organizationId,
      payload.readerId,
      payload.receiverId
    );
    const targetRooms = [
      getUserRoom(payload.receiverId),
      getUserRoom(payload.readerId),
      directRoom,
    ];
    serverIO.to(targetRooms).emit(REALTIME_SOCKET_EVENTS.MESSAGE_READ, payload);
  }
}