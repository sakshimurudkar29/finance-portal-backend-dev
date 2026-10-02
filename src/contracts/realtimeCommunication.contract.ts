import { z } from "zod";

/**
 * Socket.IO Real-Time Communication Event Names
 */
export const REALTIME_SOCKET_EVENTS = {
  // Client -> Server
  MESSAGE_SEND: "message:send",
  MESSAGE_UPDATE: "message:update",
  MESSAGE_DELETE: "message:delete",
  CHANNEL_JOIN: "channel:join",
  CHANNEL_LEAVE: "channel:leave",
  CONVERSATION_JOIN: "conversation:join",
  CONVERSATION_LEAVE: "conversation:leave",
  REACTION_ADD: "reaction:add",
  REACTION_REMOVE: "reaction:remove",

  // Server -> Authorized Recipients
  MESSAGE_NEW: "message:new",
  CHANNEL_UPDATED: "channel:updated",
  CONVERSATION_UPDATED: "conversation:updated",

  // Generic / Error
  ERROR: "error",
} as const;

export type RealtimeSocketEvent =
  (typeof REALTIME_SOCKET_EVENTS)[keyof typeof REALTIME_SOCKET_EVENTS];

/**
 * Payload Schemas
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
 * Broadcast Event Payloads (Server -> Client)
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
  content: string;
  type: "DIRECT" | "CHANNEL";
  createdAt: Date | string;
  clientMessageId?: string;
  sender?: MessageSenderSummary;
  receiver?: MessageRecipientSummary | null;
}

export interface MessageUpdateBroadcastPayload {
  id: string;
  organizationId: string;
  senderId: string;
  receiverId?: string | null;
  channel?: string | null;
  content: string;
  type: "DIRECT" | "CHANNEL";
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
