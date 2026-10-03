import { NextFunction, Request, Response } from "express";
import { channelService } from "../services/communication/channel.service";
import { conversationService } from "../services/communication/conversation.service";
import { messageService } from "../services/communication/message.service";
import {
  addChannelMemberSchema,
  channelIdParamsSchema,
  createChannelSchema,
  listChannelsQuerySchema,
  memberParamsSchema,
  updateChannelMemberSchema,
  updateChannelSchema,
  directConversationParamsSchema,
  editMessageSchema,
  messageIdParamsSchema,
  messageListQuerySchema,
  sendMessageSchema,
  addConversationMemberSchema,
  conversationIdParamsSchema,
  createGroupConversationSchema,
  reactionBodySchema,
  reactionParamsSchema,
  replyListQuerySchema,
  replyMessageSchema,
} from "../validators/communication.validator";

const currentUser = (req: Request) => req.user!;

export async function createChannel(req: Request, res: Response, next: NextFunction) {
  try {
    return res.status(201).json(await channelService.createChannel(currentUser(req), createChannelSchema.parse(req.body)));
  } catch (error) {
    return next(error);
  }
}

export async function listChannels(req: Request, res: Response, next: NextFunction) {
  try {
    const { includeArchived } = listChannelsQuerySchema.parse(req.query);
    return res.json(await channelService.listChannels(currentUser(req), includeArchived));
  } catch (error) {
    return next(error);
  }
}

export async function getChannel(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    return res.json(await channelService.getChannel(currentUser(req), id));
  } catch (error) {
    return next(error);
  }
}

export async function updateChannel(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    return res.json(await channelService.updateChannel(currentUser(req), id, updateChannelSchema.parse(req.body)));
  } catch (error) {
    return next(error);
  }
}

export async function deleteChannel(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    return res.json(await channelService.archiveChannel(currentUser(req), id));
  } catch (error) {
    return next(error);
  }
}

export async function listMembers(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    return res.json(await channelService.listMembers(currentUser(req), id));
  } catch (error) {
    return next(error);
  }
}

export async function addMember(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    return res.status(201).json(await channelService.addMember(currentUser(req), id, addChannelMemberSchema.parse(req.body)));
  } catch (error) {
    return next(error);
  }
}

export async function updateMember(req: Request, res: Response, next: NextFunction) {
  try {
    const { id, userId } = memberParamsSchema.parse(req.params);
    const { role } = updateChannelMemberSchema.parse(req.body);
    return res.json(await channelService.updateMember(currentUser(req), id, userId, role));
  } catch (error) {
    return next(error);
  }
}

export async function removeMember(req: Request, res: Response, next: NextFunction) {
  try {
    const { id, userId } = memberParamsSchema.parse(req.params);
    return res.json(await channelService.removeMember(currentUser(req), id, userId));
  } catch (error) {
    return next(error);
  }
}

export async function createDirectConversation(req: Request, res: Response, next: NextFunction) {
  try {
    const { userId } = directConversationParamsSchema.parse(req.params);
    return res.status(201).json(await conversationService.createOrGetDirectConversation(currentUser(req), userId));
  } catch (error) {
    return next(error);
  }
}

export async function listConversations(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await conversationService.listConversations(currentUser(req)));
  } catch (error) {
    return next(error);
  }
}

export async function createGroupConversation(req: Request, res: Response, next: NextFunction) {
  try {
    return res.status(201).json(
      await conversationService.createGroupConversation(
        currentUser(req),
        createGroupConversationSchema.parse(req.body)
      )
    );
  } catch (error) {
    return next(error);
  }
}

export async function getConversation(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = conversationIdParamsSchema.parse(req.params);
    return res.json(await conversationService.getConversation(currentUser(req), id));
  } catch (error) {
    return next(error);
  }
}

export async function listConversationMembers(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = conversationIdParamsSchema.parse(req.params);
    return res.json(await conversationService.listMembers(currentUser(req), id));
  } catch (error) {
    return next(error);
  }
}

export async function addConversationMember(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = conversationIdParamsSchema.parse(req.params);
    const { userId } = addConversationMemberSchema.parse(req.body);
    return res.status(201).json(await conversationService.addMember(currentUser(req), id, userId));
  } catch (error) {
    return next(error);
  }
}

export async function updateConversationMember(req: Request, res: Response, next: NextFunction) {
  try {
    const { id, userId } = memberParamsSchema.parse(req.params);
    const { role } = updateChannelMemberSchema.parse(req.body);
    return res.json(await conversationService.updateMember(currentUser(req), id, userId, role));
  } catch (error) {
    return next(error);
  }
}

export async function removeConversationMember(req: Request, res: Response, next: NextFunction) {
  try {
    const { id, userId } = memberParamsSchema.parse(req.params);
    return res.json(await conversationService.removeMember(currentUser(req), id, userId));
  } catch (error) {
    return next(error);
  }
}

export async function sendCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try {
    return res.status(201).json(await messageService.sendMessage(currentUser(req), sendMessageSchema.parse(req.body)));
  } catch (error) {
    return next(error);
  }
}

export async function sendCommunicationReply(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    const input = replyMessageSchema.parse(req.body);
    return res.status(201).json(await messageService.sendReply(currentUser(req), messageId, input));
  } catch (error) {
    return next(error);
  }
}

export async function listCommunicationMessages(req: Request, res: Response, next: NextFunction) {
  try {
    const query = messageListQuerySchema.parse(req.query);
    return res.json(await messageService.listMessages(currentUser(req), query));
  } catch (error) {
    return next(error);
  }
}

export async function editCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    const { content, mentions } = editMessageSchema.parse(req.body);
    return res.json(await messageService.editMessage(currentUser(req), messageId, content, mentions));
  } catch (error) {
    return next(error);
  }
}

export async function listCommunicationReplies(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    return res.json(await messageService.listReplies(currentUser(req), messageId, replyListQuerySchema.parse(req.query)));
  } catch (error) {
    return next(error);
  }
}

export async function addCommunicationReaction(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    const { emoji } = reactionBodySchema.parse(req.body);
    return res.json(await messageService.addCommunicationReaction(currentUser(req), messageId, emoji));
  } catch (error) {
    return next(error);
  }
}

export async function removeCommunicationReaction(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId, emoji } = reactionParamsSchema.parse(req.params);
    return res.json(await messageService.removeCommunicationReaction(currentUser(req), messageId, emoji));
  } catch (error) {
    return next(error);
  }
}

export async function deleteCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    return res.json(await messageService.deleteMessage(currentUser(req), messageId));
  } catch (error) {
    return next(error);
  }
}
