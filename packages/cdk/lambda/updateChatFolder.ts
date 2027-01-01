import { Request, Response } from 'express';
import {
  UpdateChatFolderRequest,
  UpdateChatFolderResponse,
} from 'generative-ai-use-cases';
import { requireUserName, sendJson, sendText } from './utils/http';
import { normalizeFolderName, renameChatFolder } from './repository';

/** `PUT /chats/folders/:folderId`: rename one of the caller's folders. */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const req: Partial<UpdateChatFolderRequest> = request.body ?? {};
  const name = normalizeFolderName(req.name);
  if (!name) {
    return sendJson(response, 400, {
      message: 'name must be 1 to 100 characters',
    });
  }
  const folder = await renameChatFolder(userId, request.params.folderId, name);
  if (!folder) {
    return sendText(response, 404);
  }
  const res: UpdateChatFolderResponse = { folder };
  return sendJson(response, 200, res);
};
