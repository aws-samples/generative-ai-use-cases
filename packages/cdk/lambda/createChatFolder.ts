import { Request, Response } from 'express';
import {
  CreateChatFolderRequest,
  CreateChatFolderResponse,
} from 'generative-ai-use-cases';
import { requireUserName, sendJson } from './utils/http';
import { createChatFolder, normalizeFolderName } from './repository';

/** `POST /chats/folders`: make a folder. */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const req: Partial<CreateChatFolderRequest> = request.body ?? {};
  const name = normalizeFolderName(req.name);
  if (!name) {
    return sendJson(response, 400, {
      message: 'name must be 1 to 100 characters',
    });
  }
  const folder = await createChatFolder(userId, name);
  const res: CreateChatFolderResponse = { folder };
  return sendJson(response, 200, res);
};
