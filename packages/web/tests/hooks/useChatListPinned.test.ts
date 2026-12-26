import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const mutatePinned = vi.fn();
const mutate = vi.fn();
const api = {
  listChats: vi.fn(),
  deleteChat: vi.fn(() => Promise.resolve()),
  deleteAllChats: vi.fn(() => Promise.resolve()),
  updateTitle: vi.fn(() => Promise.resolve()),
  updateChatPin: vi.fn(() => Promise.resolve()),
  listPinnedChats: () => ({ data: pinned, mutate: mutatePinned }),
  listChatFolders: () => ({ data: [], mutate: vi.fn() }),
};
const chat = (id: string, title: string) => ({
  id: 'user#u-1',
  createdDate: '1',
  updatedDate: '1',
  chatId: `chat#${id}`,
  usecase: '/chat',
  title,
  pinned: true,
});
let pinned = [chat('a', 'Plan'), chat('b', 'Notes')];

vi.mock('../../src/hooks/useChatApi', () => ({ default: () => api }));
vi.mock('../../src/hooks/usePagination', () => ({
  default: () => ({
    data: [{ data: pinned }],
    flattenData: pinned,
    mutate,
    isLoading: false,
    canLoadMore: false,
    loadMore: vi.fn(),
  }),
}));

import useChatList from '../../src/hooks/useChatList';

describe('useChatList: the pinned chats', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    pinned = [chat('a', 'Plan'), chat('b', 'Notes')];
  });

  it('are cleared when all chats are deleted', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.deleteAllChats());
    expect(mutatePinned).toHaveBeenNthCalledWith(1, [], { revalidate: false });
    // and read again once the chats are gone
    expect(mutatePinned).toHaveBeenLastCalledWith();
  });

  it('show a new title before the rename returns', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.updateChatTitle('a', 'Plan v2'));
    expect(mutatePinned.mock.calls[0]).toEqual([
      [chat('a', 'Plan v2'), chat('b', 'Notes')],
      { revalidate: false },
    ]);
  });
});
