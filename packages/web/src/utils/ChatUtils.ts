import { Chat } from 'generative-ai-use-cases';

/**
 * Extract the xxxx part from usecase#xxxx format
 * @param _usecaseId usecase#xxxx format usecaseId
 * @returns null if it is not usecase#xxxx format
 */
export const decomposeId = (_usecaseId: string): string | null => {
  if (!_usecaseId.includes('#')) {
    return null;
  }
  return _usecaseId.split('#')[1];
};

/** The page a saved chat opens on: a web search chat goes on searching the web */
export const chatPath = (chat: Pick<Chat, 'chatId' | 'usecase'>): string => {
  const page =
    chat.usecase === '/web-search' &&
    import.meta.env.VITE_APP_WEB_SEARCH_ENABLED === 'true'
      ? '/web-search'
      : '/chat';
  return `${page}/${decomposeId(chat.chatId) ?? ''}`;
};
