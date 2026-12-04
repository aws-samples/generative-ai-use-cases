import { Request, Response } from 'express';
import { UpdateChatPinRequest } from 'generative-ai-use-cases';
import { requireUserName, sendJson, sendText } from './utils/http';
import { findChatById, setChatPinned } from './repository';

/** `PUT /chats/:chatId/pin`: pin one of the caller's chats or unpin it. */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const req: Partial<UpdateChatPinRequest> = request.body ?? {};
  if (typeof req.pinned !== 'boolean') {
    return sendJson(response, 400, { message: 'pinned must be a boolean' });
  }

  const chatItem = await findChatById(userId, request.params.chatId);
  if (!chatItem) {
    return sendText(response, 404);
  }

  const chat = await setChatPinned(
    chatItem.id,
    chatItem.createdDate,
    req.pinned
  );
  if (!chat) {
    return sendText(response, 404);
  }
  return sendJson(response, 200, { chat });
};
