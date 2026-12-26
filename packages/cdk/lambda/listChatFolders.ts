import { Request, Response } from 'express';
import { ListChatFoldersResponse } from 'generative-ai-use-cases';
import { requireUserName, sendJson } from './utils/http';
import { listChatFolders } from './repository';

/** `GET /chats/folders`: all the caller's folders with their chats. */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const folders: ListChatFoldersResponse = await listChatFolders(userId);
  return sendJson(response, 200, folders);
};
