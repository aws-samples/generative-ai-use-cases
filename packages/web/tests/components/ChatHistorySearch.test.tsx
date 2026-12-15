import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import ChatHistorySearch from '../../src/components/ChatHistorySearch';

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../../src/hooks/useHttp', () => ({ default: () => ({ api }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it('continues from an empty page and highlights the message in the result', async () => {
  const cursor = { afterChat: '42' };
  api.post
    .mockResolvedValueOnce({ data: { matches: [], cursor } })
    .mockResolvedValueOnce({
      data: {
        matches: [
          {
            chatId: 'chat#older',
            title: 'Meeting notes',
            excerpt: {
              source: 'message',
              before: 'Decision: ',
              match: 'Launch',
              after: ' in May',
            },
          },
        ],
      },
    });
  render(
    <MemoryRouter>
      <ChatHistorySearch query="launch" />
    </MemoryRouter>
  );
  const more = await screen.findByRole('button', {
    name: 'chat.search_history_more',
  });
  expect(screen.queryByText('chat.search_history_empty')).toBeNull();
  fireEvent.click(more);

  const match = await screen.findByText('Launch');
  expect(match.tagName).toBe('MARK');
  expect(match.closest('a')?.getAttribute('href')).toBe('/chat/older');
  expect(api.post).toHaveBeenLastCalledWith(
    'chats/search',
    { query: 'launch', cursor },
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
});
