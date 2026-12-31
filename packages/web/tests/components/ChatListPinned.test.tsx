import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import ChatList from '../../src/components/ChatList';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'ja', resolvedLanguage: 'ja' },
  }),
}));

const now = `${Date.now()}`;
const chat = (id: string, title: string, pinned?: boolean) => ({
  id: 'user#u-1',
  createdDate: now,
  updatedDate: now,
  chatId: `chat#${id}`,
  usecase: '/chat',
  title,
  ...(pinned ? { pinned } : {}),
});

const lists = vi.hoisted(() => ({
  chats: [] as unknown[],
  pinnedChats: [] as unknown[],
  canLoadMore: false,
  isValidating: false,
  error: undefined as Error | undefined,
  loadMore: vi.fn(),
  mutate: vi.fn(),
  setSize: vi.fn(),
  size: 1,
}));

vi.mock('../../src/hooks/useChatList', () => ({
  default: () => ({
    chats: lists.chats,
    pinnedChats: lists.pinnedChats,
    setChatPinned: vi.fn(),
    loading: false,
    deleteChat: vi.fn(),
    updateChatTitle: vi.fn(),
    canLoadMore: lists.canLoadMore,
    isValidating: lists.isValidating,
    error: lists.error,
    loadMore: lists.loadMore,
    mutate: lists.mutate,
    size: lists.size,
    setSize: lists.setSize,
  }),
}));

const renderList = (searchWords: string[] = []) =>
  render(
    <MemoryRouter>
      <ChatList searchWords={searchWords} />
    </MemoryRouter>
  );

describe('ChatList pinned chats', () => {
  beforeEach(() => {
    // The paged history also has the pinned chat
    lists.chats = [chat('a', 'Pinned plan', true), chat('b', 'Daily notes')];
    lists.pinnedChats = [chat('a', 'Pinned plan', true)];
  });

  it('orders pinned chats by the activity on the loaded history', () => {
    const older = `${Number(now) - 60_000}`;
    const newer = `${Number(now) + 60_000}`;
    const stale = (id: string, title: string) => ({
      ...chat(id, title, true),
      updatedDate: older,
    });
    // Both were fetched with old activity; 'b' has since received a message
    lists.pinnedChats = [stale('a', 'First pin'), stale('b', 'Second pin')];
    lists.chats = [
      { ...stale('b', 'Second pin'), updatedDate: newer },
      { ...stale('a', 'First pin'), updatedDate: now },
    ];
    renderList();
    const titles = screen.getAllByText(/pin$/).map((e) => e.textContent);
    expect(titles).toEqual(['Second pin', 'First pin']);
  });

  it('lists pinned chats once, in their own section at the top', () => {
    renderList();
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings[0]).toBe('chat.history_pinned');
    expect(screen.getAllByText('Pinned plan')).toHaveLength(1);
    expect(screen.getByText('Daily notes')).toBeTruthy();
  });

  it('hides the section when the search does not match a pinned chat', () => {
    renderList(['daily']);
    expect(screen.queryByText('chat.history_pinned')).toBeNull();
  });
});

describe('ChatList title search', () => {
  const element = (words: string[]) => (
    <MemoryRouter>
      <ChatList searchWords={words} />
    </MemoryRouter>
  );

  beforeEach(() => {
    vi.useFakeTimers();
    lists.chats = [chat('recent', 'Daily notes')];
    lists.pinnedChats = [];
    lists.canLoadMore = true;
    lists.isValidating = false;
    lists.error = undefined;
    lists.size = 1;
    lists.setSize.mockClear();
    lists.loadMore.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('checks older pages, reuses results when the term changes, and waits before reporting no matches', () => {
    const { rerender } = render(element(['history']));
    expect(screen.queryByText('chat.search_history_empty')).toBeNull();
    expect(lists.loadMore).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(250));
    expect(lists.loadMore).toHaveBeenCalledTimes(1);

    lists.isValidating = true;
    lists.size = 2;
    rerender(element(['plan']));
    expect(lists.loadMore).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toBe('common.loading');

    lists.isValidating = false;
    lists.canLoadMore = false;
    lists.chats = [...lists.chats, chat('older', 'Project plan')];
    rerender(element(['plan']));
    expect(screen.getByText('plan')).toBeTruthy();
    expect(lists.loadMore).toHaveBeenCalledTimes(1);

    rerender(element(['missing']));
    expect(screen.getByRole('status').textContent).toBe(
      'chat.search_history_empty'
    );

    rerender(element([]));
    expect(lists.setSize).toHaveBeenCalledWith(1);
  });

  it('stops requesting pages when the search is cleared or a request fails', () => {
    const { rerender } = render(element(['history']));
    rerender(element([]));
    act(() => vi.advanceTimersByTime(250));
    expect(lists.loadMore).not.toHaveBeenCalled();
    expect(lists.setSize).not.toHaveBeenCalled();

    lists.error = new Error('request failed');
    rerender(element(['history']));
    act(() => vi.advanceTimersByTime(250));
    expect(lists.loadMore).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(
      'chat.search_history_error'
    );
    expect(screen.queryByText('chat.search_history_empty')).toBeNull();

    rerender(element([]));
    expect(screen.getByRole('alert').textContent).toBe('common.error');
    expect(
      screen.getByRole('button', { name: 'chat.search_history_retry' })
    ).toBeTruthy();
  });
});
