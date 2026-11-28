import { Request, Response } from 'express';
import { ListPinnedChatsResponse } from 'generative-ai-use-cases';
import { requireUserName, sendJson } from './utils/http';
import { listPinnedChats } from './repository';

/** `GET /chats/pinned`: all the caller's pinned chats. */
export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId: string = requireUserName(request);
  const chats: ListPinnedChatsResponse = await listPinnedChats(userId);
  return sendJson(response, 200, chats);
};
