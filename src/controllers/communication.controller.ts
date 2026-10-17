import { NextFunction, Request, Response } from "express";
import { channelService } from "../services/communication/channel.service";
import { conversationService } from "../services/communication/conversation.service";
import { messageService } from "../services/communication/message.service";
import { getIO, broadcastMessageNew } from "../lib/socket";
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
  readMessageBodySchema,
  savedMessagesQuerySchema,
  communicationSearchQuerySchema,
  createMessageLinkSchema,
  messageLinkListQuerySchema,
  messageLinkParamsSchema,
  updateConversationMemberSchema,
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

export async function restoreChannel(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    return res.json(await channelService.restoreChannel(currentUser(req), id));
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
    const input = updateChannelMemberSchema.parse(req.body);
    return res.json(await channelService.updateMember(currentUser(req), id, userId, input.role));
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
    const { role } = updateConversationMemberSchema.parse(req.body);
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
    const message = await messageService.sendMessage(currentUser(req), sendMessageSchema.parse(req.body));
    try {
      const io = getIO();
      broadcastMessageNew(io, message as any);
    } catch {
      // Socket.io might not be initialized in isolated test environments
    }
    return res.status(201).json(message);
  } catch (error) {
    return next(error);
  }
}

export async function sendCommunicationReply(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    const input = replyMessageSchema.parse(req.body);
    const reply = await messageService.sendReply(currentUser(req), messageId, input);
    try {
      const io = getIO();
      broadcastMessageNew(io, reply as any);
    } catch {
      // Socket.io might not be initialized in isolated test environments
    }
    return res.status(201).json(reply);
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

export async function markChannelRead(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = channelIdParamsSchema.parse(req.params);
    const { lastReadMessageId } = readMessageBodySchema.parse(req.body);
    return res.json(await messageService.markRead(currentUser(req), { channelId: id }, lastReadMessageId));
  } catch (error) { return next(error); }
}

export async function markConversationRead(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = conversationIdParamsSchema.parse(req.params);
    const { lastReadMessageId } = readMessageBodySchema.parse(req.body);
    return res.json(await messageService.markRead(currentUser(req), { conversationId: id }, lastReadMessageId));
  } catch (error) { return next(error); }
}

export async function getUnreadCommunicationCounts(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.getUnreadCounts(currentUser(req))); }
  catch (error) { return next(error); }
}

export async function pinCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.pinMessage(currentUser(req), messageIdParamsSchema.parse(req.params).messageId)); }
  catch (error) { return next(error); }
}

export async function unpinCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.unpinMessage(currentUser(req), messageIdParamsSchema.parse(req.params).messageId)); }
  catch (error) { return next(error); }
}

export async function listChannelPins(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.listPins(currentUser(req), { channelId: channelIdParamsSchema.parse(req.params).id })); }
  catch (error) { return next(error); }
}

export async function listConversationPins(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.listPins(currentUser(req), { conversationId: conversationIdParamsSchema.parse(req.params).id })); }
  catch (error) { return next(error); }
}

export async function saveCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.saveMessage(currentUser(req), messageIdParamsSchema.parse(req.params).messageId)); }
  catch (error) { return next(error); }
}

export async function unsaveCommunicationMessage(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.unsaveMessage(currentUser(req), messageIdParamsSchema.parse(req.params).messageId)); }
  catch (error) { return next(error); }
}

export async function listSavedCommunicationMessages(req: Request, res: Response, next: NextFunction) {
  try { return res.json(await messageService.listSavedMessages(currentUser(req), savedMessagesQuerySchema.parse(req.query))); }
  catch (error) { return next(error); }
}

export async function searchCommunicationMessages(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await messageService.searchMessages(currentUser(req), communicationSearchQuerySchema.parse(req.query)));
  } catch (error) { return next(error); }
}

export async function createCommunicationMessageLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    return res.status(201).json(await messageService.createMessageLink(
      currentUser(req),
      messageId,
      createMessageLinkSchema.parse(req.body)
    ));
  } catch (error) { return next(error); }
}

export async function listCommunicationMessageLinks(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId } = messageIdParamsSchema.parse(req.params);
    return res.json(await messageService.listMessageLinks(currentUser(req), messageId));
  } catch (error) { return next(error); }
}

export async function deleteCommunicationMessageLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { messageId, linkId } = messageLinkParamsSchema.parse(req.params);
    return res.json(await messageService.deleteMessageLink(currentUser(req), messageId, linkId));
  } catch (error) { return next(error); }
}

export async function listCommunicationTargetLinks(req: Request, res: Response, next: NextFunction) {
  try {
    return res.json(await messageService.listTargetMessageLinks(
      currentUser(req),
      messageLinkListQuerySchema.parse(req.query)
    ));
  } catch (error) { return next(error); }
}
