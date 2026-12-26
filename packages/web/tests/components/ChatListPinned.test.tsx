import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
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
}));

vi.mock('../../src/hooks/useChatList', () => ({
  default: () => ({
    chats: lists.chats,
    pinnedChats: lists.pinnedChats,
    setChatPinned: vi.fn(),
    folders: [],
    createFolder: vi.fn(),
    renameFolder: vi.fn(),
    deleteFolder: vi.fn(),
    moveChatToFolder: vi.fn(),
    loading: false,
    deleteChat: vi.fn(),
    updateChatTitle: vi.fn(),
    canLoadMore: false,
    loadMore: vi.fn(),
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
