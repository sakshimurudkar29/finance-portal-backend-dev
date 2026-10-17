import { z } from "zod";

/**
 * Socket.IO Real-Time Communication Event Names (Task 1 & Task 2)
 */
export const REALTIME_SOCKET_EVENTS = {
  // Client -> Server (Task 1)
  MESSAGE_SEND: "message:send",
  MESSAGE_UPDATE: "message:update",
  MESSAGE_DELETE: "message:delete",
  CHANNEL_JOIN: "channel:join",
  CHANNEL_LEAVE: "channel:leave",
  CONVERSATION_JOIN: "conversation:join",
  CONVERSATION_LEAVE: "conversation:leave",
  REACTION_ADD: "reaction:add",
  REACTION_REMOVE: "reaction:remove",

  // Server -> Authorized Recipients (Task 1)
  MESSAGE_NEW: "message:new",
  CHANNEL_UPDATED: "channel:updated",
  CONVERSATION_UPDATED: "conversation:updated",

  // Task 2 Live Collaboration Events (Client -> Server & Server -> Client)
  THREAD_REPLY: "thread:reply",
  MENTION_NEW: "mention:new",
  TYPING_START: "typing:start",
  TYPING_STOP: "typing:stop",
  PRESENCE_UPDATE: "presence:update",
  MESSAGE_READ: "message:read",
  RECOVERY_SYNC: "recovery:sync",
  MESSAGE_SYNC: "message:sync",

  // Generic / Error
  ERROR: "error",
} as const;

export type RealtimeSocketEvent =
  (typeof REALTIME_SOCKET_EVENTS)[keyof typeof REALTIME_SOCKET_EVENTS];

/**
 * Task 1 Payload Schemas
 */

export const messageSendSchema = z
  .object({
    receiverId: z.string().trim().min(1, "receiverId cannot be empty").optional(),
    channel: z.string().trim().min(1, "channel cannot be empty").max(100).optional(),
    content: z
      .string()
      .trim()
      .min(1, "Message content cannot be empty")
      .max(2000, "Message content cannot exceed 2000 characters"),
    clientMessageId: z.string().trim().min(1).max(100).optional(),
    mentionedUserIds: z.array(z.string().trim().min(1)).optional(),
  })
  .refine(
    (data) => (Boolean(data.receiverId) !== Boolean(data.channel)),
    {
      message: "Provide either receiverId or channel, but not both",
    }
  );

export type MessageSendPayload = z.infer<typeof messageSendSchema>;

export const messageUpdateSchema = z.object({
  messageId: z.string().trim().min(1, "Message ID is required"),
  content: z
    .string()
    .trim()
    .min(1, "Message content cannot be empty")
    .max(2000, "Message content cannot exceed 2000 characters"),
});

export type MessageUpdatePayload = z.infer<typeof messageUpdateSchema>;

export const messageDeleteSchema = z.object({
  messageId: z.string().trim().min(1, "Message ID is required"),
});

export type MessageDeletePayload = z.infer<typeof messageDeleteSchema>;

export const channelJoinSchema = z.object({
  channel: z
    .string()
    .trim()
    .min(1, "Channel name/identifier is required")
    .max(100, "Channel identifier cannot exceed 100 characters")
    .regex(/^[a-zA-Z0-9_\-.:#]+$/, "Channel identifier contains invalid characters"),
});

export type ChannelJoinPayload = z.infer<typeof channelJoinSchema>;

export const channelLeaveSchema = z.object({
  channel: z
    .string()
    .trim()
    .min(1, "Channel name/identifier is required")
    .max(100, "Channel identifier cannot exceed 100 characters"),
});

export type ChannelLeavePayload = z.infer<typeof channelLeaveSchema>;

export const conversationJoinSchema = z.object({
  conversationId: z
    .string()
    .trim()
    .min(1, "Conversation identifier is required")
    .max(100, "Conversation identifier cannot exceed 100 characters"),
});

export type ConversationJoinPayload = z.infer<typeof conversationJoinSchema>;

export const conversationLeaveSchema = z.object({
  conversationId: z
    .string()
    .trim()
    .min(1, "Conversation identifier is required")
    .max(100, "Conversation identifier cannot exceed 100 characters"),
});

export type ConversationLeavePayload = z.infer<typeof conversationLeaveSchema>;

export const channelUpdatedSchema = z.object({
  channel: z.string().trim().min(1),
  organizationId: z.string().trim().min(1),
  action: z.string().trim().min(1),
  metadata: z.record(z.any()).optional(),
  updatedAt: z.union([z.string(), z.date()]),
});

export type ChannelUpdatedPayload = z.infer<typeof channelUpdatedSchema>;

export const conversationUpdatedSchema = z.object({
  conversationId: z.string().trim().min(1),
  organizationId: z.string().trim().min(1),
  action: z.string().trim().min(1),
  metadata: z.record(z.any()).optional(),
  updatedAt: z.union([z.string(), z.date()]),
});

export type ConversationUpdatedPayload = z.infer<typeof conversationUpdatedSchema>;

export const reactionAddSchema = z.object({
  messageId: z.string().trim().min(1, "Message ID is required"),
  emoji: z
    .string()
    .trim()
    .min(1, "Emoji cannot be empty")
    .max(32, "Emoji cannot exceed 32 characters"),
});

export type ReactionAddPayload = z.infer<typeof reactionAddSchema>;

export const reactionRemoveSchema = z.object({
  messageId: z.string().trim().min(1, "Message ID is required"),
  emoji: z
    .string()
    .trim()
    .min(1, "Emoji cannot be empty")
    .max(32, "Emoji cannot exceed 32 characters"),
});

export type ReactionRemovePayload = z.infer<typeof reactionRemoveSchema>;

export interface ReactionBroadcastPayload {
  messageId: string;
  userId: string;
  organizationId: string;
  emoji: string;
  action: "added" | "removed";
  channel?: string | null;
  receiverId?: string | null;
  senderId?: string;
  createdAt?: Date | string;
}

/**
 * Task 2 Collaboration Payload Schemas
 */

// 1. Thread Replies
export const threadReplySchema = z.object({
  parentMessageId: z.string().trim().min(1, "parentMessageId is required"),
  content: z
    .string()
    .trim()
    .min(1, "Content cannot be empty")
    .max(2000, "Content cannot exceed 2000 characters"),
  clientMessageId: z.string().trim().min(1).max(100).optional(),
  mentionedUserIds: z.array(z.string().trim().min(1)).optional(),
});

export type ThreadReplyPayload = z.infer<typeof threadReplySchema>;

export interface ThreadReplyBroadcastPayload extends MessageNewPayload {
  parentMessageId: string;
}

// 2. Mentions
export const mentionNewSchema = z.object({
  messageId: z.string().trim().min(1, "messageId is required"),
  mentionedUserId: z.string().trim().min(1, "mentionedUserId is required"),
});

export type MentionNewPayload = z.infer<typeof mentionNewSchema>;

export interface MentionBroadcastPayload {
  messageId: string;
  parentMessageId?: string | null;
  organizationId: string;
  senderId: string;
  senderName: string;
  mentionedUserId: string;
  channel?: string | null;
  receiverId?: string | null;
  contentPreview: string;
  createdAt: Date | string;
}

// 3. Typing Indicators
export const typingStartSchema = z
  .object({
    channel: z.string().trim().min(1).max(100).optional(),
    peerUserId: z.string().trim().min(1).max(100).optional(),
    conversationId: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (data) => Boolean(data.channel || data.peerUserId || data.conversationId),
    { message: "Must provide either channel, peerUserId, or conversationId" }
  );

export type TypingStartPayload = z.infer<typeof typingStartSchema>;

export const typingStopSchema = typingStartSchema;
export type TypingStopPayload = z.infer<typeof typingStopSchema>;

export interface TypingBroadcastPayload {
  userId: string;
  userName: string;
  channel?: string | null;
  peerUserId?: string | null;
  conversationId?: string | null;
  isTyping: boolean;
  timestamp: Date | string;
}

// 4. Presence
export const PRESENCE_STATUSES = ["ONLINE", "AWAY", "BUSY", "OFFLINE"] as const;
export type PresenceStatus = (typeof PRESENCE_STATUSES)[number];

export const presenceUpdateSchema = z.object({
  status: z.enum(PRESENCE_STATUSES),
  customStatus: z.string().trim().max(100).optional(),
});

export type PresenceUpdatePayload = z.infer<typeof presenceUpdateSchema>;

export interface PresenceBroadcastPayload {
  userId: string;
  organizationId: string;
  status: PresenceStatus;
  customStatus?: string;
  lastActiveAt: Date | string;
}

// 5. Message Read State
export const messageReadSchema = z
  .object({
    messageId: z.string().trim().min(1).optional(),
    messageIds: z.array(z.string().trim().min(1)).optional(),
    channel: z.string().trim().min(1).max(100).optional(),
    peerUserId: z.string().trim().min(1).max(100).optional(),
  })
  .refine(
    (data) => Boolean(data.messageId || data.messageIds?.length || data.channel || data.peerUserId),
    { message: "Must provide messageId, messageIds, channel, or peerUserId" }
  );

export type MessageReadPayload = z.infer<typeof messageReadSchema>;

export interface MessageReadBroadcastPayload {
  readerId: string;
  readerName: string;
  organizationId: string;
  messageId?: string;
  messageIds?: string[];
  channel?: string | null;
  receiverId?: string | null;
  readAt: Date | string;
}

// 6. Recovery & Sync
export const recoverySyncSchema = z.object({
  since: z.union([z.string().trim().min(1), z.date()]),
  channel: z.string().trim().min(1).max(100).optional(),
  peerUserId: z.string().trim().min(1).max(100).optional(),
});

export type RecoverySyncPayload = z.infer<typeof recoverySyncSchema>;

export interface RecoverySyncResponsePayload {
  messages: MessageNewPayload[];
  unreadCount: number;
  syncedAt: Date | string;
}

/**
 * Common Broadcast Payloads (Server -> Client)
 */

export interface MessageSenderSummary {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

export interface MessageRecipientSummary {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string | null;
}

export interface MessageNewPayload {
  id: string;
  organizationId: string;
  senderId: string;
  receiverId?: string | null;
  channel?: string | null;
  channelId?: string | null;
  conversationId?: string | null;
  memberUserIds?: string[];
  content: string;
  type: "DIRECT" | "CHANNEL" | "TEXT" | "SYSTEM" | string;
  parentMessageId?: string | null;
  isEdited?: boolean;
  mentionedUserIds?: string[];
  createdAt: Date | string;
  updatedAt?: Date | string;
  clientMessageId?: string;
  sender?: MessageSenderSummary;
  receiver?: MessageRecipientSummary | null;
  reactions?: Array<{ emoji: string; count: number; users: string[] }>;
  readBy?: string[];
}

export interface MessageUpdateBroadcastPayload {
  id: string;
  organizationId: string;
  senderId: string;
  receiverId?: string | null;
  channel?: string | null;
  content: string;
  type: "DIRECT" | "CHANNEL";
  parentMessageId?: string | null;
  isEdited?: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  sender?: MessageSenderSummary;
  receiver?: MessageRecipientSummary | null;
}

export interface MessageDeleteEventPayload {
  messageId: string;
  organizationId: string;
  channel?: string | null;
  receiverId?: string | null;
  senderId: string;
  deletedAt: Date | string;
}

export interface SocketErrorPayload {
  success: false;
  error: string;
  message: string;
  details?: unknown;
}

export interface SocketAckResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
}

/**
 * Room naming helpers enforcing tenant/organization isolation
 */
export function getChannelRoom(organizationId: string, channel: string): string {
  const normalizedChannel = channel.trim().toLowerCase();
  return `org:${organizationId}:channel:${normalizedChannel}`;
}

export function getConversationRoom(organizationId: string, conversationId: string): string {
  const normalizedConv = conversationId.trim();
  return `org:${organizationId}:conversation:${normalizedConv}`;
}

export function getDirectConversationRoom(
  organizationId: string,
  userA: string,
  userB: string
): string {
  const sortedUsers = [userA, userB].sort().join(":");
  return `org:${organizationId}:conversation:${sortedUsers}`;
}

export function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

export function getOrgRoom(organizationId: string): string {
  return `org:${organizationId}`;
}
