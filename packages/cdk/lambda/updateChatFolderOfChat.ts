import { Request, Response } from 'express';
import { UpdateChatFolderOfChatRequest } from 'generative-ai-use-cases';
import { requireUserName, sendJson, sendText } from './utils/http';
import { findChatById, setChatFolder } from './repository';

/**
 * `PUT /chats/:chatId/folder`: put one of the caller's chats in one of their
 * folders, or take it out of its folder with `folderId: null`.
 */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const req: Partial<UpdateChatFolderOfChatRequest> = request.body ?? {};
  const folderId = req.folderId;
  if (folderId !== null && (typeof folderId !== 'string' || folderId === '')) {
    return sendJson(response, 400, {
      message: 'folderId must be a folder id or null',
    });
  }

  const chatItem = await findChatById(userId, request.params.chatId);
  if (!chatItem) {
    return sendText(response, 404);
  }

  const done = await setChatFolder(userId, chatItem.createdDate, folderId);
  if (!done) {
    return sendJson(response, 404, { message: 'folder not found' });
  }
  return sendText(response, 204);
};
