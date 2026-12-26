import { Request, Response } from 'express';
import { requireUserName, sendText } from './utils/http';
import { deleteChatFolder } from './repository';

/**
 * `DELETE /chats/folders/:folderId`: delete one of the caller's folders. Its
 * chats are kept and go back to the history by date.
 */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const deleted = await deleteChatFolder(userId, request.params.folderId);
  return sendText(response, deleted ? 204 : 404);
};
