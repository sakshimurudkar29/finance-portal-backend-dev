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
});

export const updateChannelSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    visibility: z.enum(["PUBLIC", "PRIVATE"]).optional(),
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

export const sendMessageSchema = z
  .object({
    channelId: z.string().min(1).optional(),
    conversationId: z.string().min(1).optional(),
    content: z.string().trim().min(1).max(10000),
    type: z.enum(["TEXT", "SYSTEM"]).default("TEXT"),
    attachments: z.array(z.string().min(1)).max(20).default([]),
  })
  .refine((value) => Boolean(value.channelId) !== Boolean(value.conversationId), {
    message: "Exactly one of channelId or conversationId is required.",
  })
  .refine((value) => new Set(value.attachments).size === value.attachments.length, {
    message: "Attachments must not contain duplicates.",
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
});
