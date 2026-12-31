import { Request, Response } from 'express';
import { ChatSearchCursor, ChatSearchResponse } from 'generative-ai-use-cases';
import { listChats, listMessagePage } from './repository';
import { requireUserName, sendJson } from './utils/http';

const QUERY_BUDGET = 20;
const EXCERPT_CONTEXT = 48;

const validDate = (value: unknown) =>
  value === undefined ||
  (typeof value === 'string' && /^\d{1,20}(?:#\d{1,20})?$/.test(value));

export const handler = async (
  request: Request,
  response: Response
): Promise<void> => {
  const userId = requireUserName(request);
  const { query, cursor } = request.body ?? {};
  if (
    typeof query !== 'string' ||
    query.length > 200 ||
    !query.trim() ||
    (cursor !== undefined &&
      (!cursor ||
        typeof cursor !== 'object' ||
        Array.isArray(cursor) ||
        !validDate(cursor.afterChat) ||
        (cursor.messagePosition !== undefined &&
          (!cursor.messagePosition ||
            typeof cursor.messagePosition.chatDate !== 'string' ||
            typeof cursor.messagePosition.afterMessage !== 'string' ||
            !validDate(cursor.messagePosition.chatDate) ||
            !validDate(cursor.messagePosition.afterMessage)))))
  ) {
    return sendJson(response, 400, { message: 'Invalid search request' });
  }

  const pattern = new RegExp(
    query
      .trim()
      .split(/\s+/)
      .map((word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|'),
    'iu'
  );
  let { afterChat, messagePosition }: ChatSearchCursor = cursor ?? {};
  const matches: ChatSearchResponse['matches'] = [];
  let remaining = QUERY_BUDGET;

  while (remaining > 1) {
    // The client supplies positions only. Every message partition is selected
    // from a chat in the authenticated user's own history.
    const start = afterChat
      ? Buffer.from(
          JSON.stringify({ id: `user#${userId}`, createdDate: afterChat })
        ).toString('base64')
      : undefined;
    const page = await listChats(userId, start, 1);
    remaining--;
    const chat = page.data[0];
    if (!chat) return sendJson(response, 200, { matches });

    const result = { chatId: chat.chatId, title: chat.title };
    const titleHit = pattern.exec(chat.title);
    if (titleHit) {
      matches.push({
        ...result,
        excerpt: {
          source: 'title',
          before: chat.title.slice(0, titleHit.index),
          match: titleHit[0],
          after: chat.title.slice(titleHit.index + titleHit[0].length),
        },
      });
    } else {
      const messages = await listMessagePage(
        chat.chatId.slice('chat#'.length),
        messagePosition?.chatDate === chat.createdDate
          ? { id: chat.chatId, createdDate: messagePosition.afterMessage }
          : undefined
      );
      remaining--;
      let found = false;
      for (const message of messages.messages) {
        if (message.role !== 'user' && message.role !== 'assistant') continue;
        const hit = pattern.exec(message.content);
        if (!hit) continue;
        const end = hit.index + hit[0].length;
        const before = Math.max(0, hit.index - EXCERPT_CONTEXT);
        const after = end + EXCERPT_CONTEXT;
        matches.push({
          ...result,
          excerpt: {
            source: 'message',
            before:
              (before ? '…' : '') + message.content.slice(before, hit.index),
            match: hit[0],
            after:
              message.content.slice(end, after) +
              (after < message.content.length ? '…' : ''),
          },
        });
        found = true;
        break;
      }
      if (!found && messages.lastEvaluatedKey) {
        messagePosition = {
          chatDate: chat.createdDate,
          afterMessage: messages.lastEvaluatedKey.createdDate as string,
        };
        continue;
      }
    }

    afterChat = chat.createdDate;
    messagePosition = undefined;
    if (!page.lastEvaluatedKey) return sendJson(response, 200, { matches });
  }

  const next: ChatSearchResponse = {
    matches,
    cursor: { afterChat, messagePosition },
  };
  return sendJson(response, 200, next);
};
