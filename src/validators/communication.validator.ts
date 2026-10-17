import { z } from "zod";

export const channelIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const memberParamsSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
});

export const createChannelSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).nullable().optional(),
  visibility: z.enum(["PUBLIC", "PRIVATE"]).default("PUBLIC"),
  audience: z.enum(["INTERNAL", "CLIENT_SHARED"]).default("INTERNAL"),
  clientId: z.string().min(1).nullable().optional(),
});

export const updateChannelSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    visibility: z.enum(["PUBLIC", "PRIVATE"]).optional(),
    audience: z.enum(["INTERNAL", "CLIENT_SHARED"]).optional(),
    clientId: z.string().min(1).nullable().optional(),
    isReadOnly: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one channel field is required.",
  });

export const listChannelsQuerySchema = z.object({
  includeArchived: z
    .preprocess((value) => value === "true", z.boolean())
    .default(false),
});

export const addChannelMemberSchema = z.object({
  userId: z.string().min(1),
  role: z.enum(["OWNER", "ADMIN", "MEMBER"]).default("MEMBER"),
});

export const updateChannelMemberSchema = z.object({
  role: z.enum(["OWNER", "ADMIN", "MEMBER"]).optional(),
}).refine((value) => value.role !== undefined, {
  message: "At least one member field is required.",
});

export const updateConversationMemberSchema = z.object({
  role: z.enum(["OWNER", "ADMIN", "MEMBER"]),
});

export const directConversationParamsSchema = z.object({
  userId: z.string().min(1),
});

export const createGroupConversationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  memberIds: z.array(z.string().min(1)).min(2).max(100),
}).refine((value) => new Set(value.memberIds).size === value.memberIds.length, {
  message: "memberIds must not contain duplicates.",
});

export const conversationIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const addConversationMemberSchema = z.object({
  userId: z.string().min(1),
});

const structuredMentionsSchema = z.object({
  userIds: z.array(z.string().min(1)).max(100).default([]),
  types: z.array(z.enum(["CHANNEL", "HERE"])).max(2).default([]),
}).refine((value) => new Set(value.userIds).size === value.userIds.length, {
  message: "Mentioned user IDs must not contain duplicates.",
}).refine((value) => new Set(value.types).size === value.types.length, {
  message: "Mention types must not contain duplicates.",
});

export const sendMessageSchema = z
  .object({
    channelId: z.string().min(1).optional(),
    conversationId: z.string().min(1).optional(),
    parentMessageId: z.string().min(1).optional(),
    content: z.string().trim().min(1).max(10000),
    type: z.literal("TEXT").default("TEXT"),
    visibility: z.enum(["INTERNAL", "CLIENT_VISIBLE"]).default("INTERNAL"),
    attachments: z.array(z.string().min(1)).max(20).default([]),
    mentions: structuredMentionsSchema.default({ userIds: [], types: [] }),
  })
  .refine((value) => Boolean(value.channelId) !== Boolean(value.conversationId), {
    message: "Exactly one of channelId or conversationId is required.",
  })
  .refine((value) => new Set(value.attachments).size === value.attachments.length, {
    message: "Attachments must not contain duplicates.",
  });

export const replyMessageSchema = z.object({
  content: z.string().trim().min(1).max(10000),
  attachments: z.array(z.string().min(1)).max(20).default([]),
  mentions: structuredMentionsSchema.default({ userIds: [], types: [] }),
});

export const messageListQuerySchema = z
  .object({
    channelId: z.string().min(1).optional(),
    conversationId: z.string().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    cursor: z.string().min(1).optional(),
  })
  .refine((value) => Boolean(value.channelId) !== Boolean(value.conversationId), {
    message: "Exactly one of channelId or conversationId is required.",
  });

export const messageIdParamsSchema = z.object({
  messageId: z.string().min(1),
});

export const editMessageSchema = z.object({
  content: z.string().trim().min(1).max(10000),
  mentions: structuredMentionsSchema.default({ userIds: [], types: [] }),
});

export const reactionBodySchema = z.object({
  emoji: z.string().trim().min(1).max(32),
});

export const reactionParamsSchema = z.object({
  messageId: z.string().min(1),
  emoji: z.string().min(1).max(32),
});

export const replyListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).optional(),
});

export const readMessageBodySchema = z.object({
  lastReadMessageId: z.string().min(1),
});

export const savedMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().min(1).optional(),
});

export const communicationSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(100),
  channelId: z.string().min(1).optional(),
  conversationId: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(50),
  cursor: z.string().min(1).optional(),
}).refine((value) => !(value.channelId && value.conversationId), {
  message: "Only one of channelId or conversationId may be provided.",
});

export const messageLinkTargetTypeSchema = z.enum([
  "TASK", "LEAD", "DEAL", "CONTACT", "COMPANY", "MEETING", "PROJECT", "DOCUMENT",
]);

export const createMessageLinkSchema = z.object({
  targetType: messageLinkTargetTypeSchema,
  targetId: z.string().min(1),
});

export const messageLinkListQuerySchema = z.object({
  targetType: messageLinkTargetTypeSchema,
  targetId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(50).default(50),
  cursor: z.string().min(1).optional(),
});

export const messageLinkParamsSchema = z.object({
  messageId: z.string().min(1),
  linkId: z.string().min(1),
});
