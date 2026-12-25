import { afterEach, describe, expect, it, vi } from 'vitest';
import { chatPath } from '../../src/utils/ChatUtils';

afterEach(() => vi.unstubAllEnvs());

describe('chatPath', () => {
  const chatId = 'chat#abc';

  it('opens a web search chat on its own page while it is enabled', () => {
    vi.stubEnv('VITE_APP_WEB_SEARCH_ENABLED', 'true');
    expect(chatPath({ chatId, usecase: '/web-search' })).toBe(
      '/web-search/abc'
    );
    expect(chatPath({ chatId, usecase: '/chat' })).toBe('/chat/abc');
  });

  it('opens it as a chat when the web search is turned off', () => {
    vi.stubEnv('VITE_APP_WEB_SEARCH_ENABLED', 'false');
    expect(chatPath({ chatId, usecase: '/web-search' })).toBe('/chat/abc');
  });
});
