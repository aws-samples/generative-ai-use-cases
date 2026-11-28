import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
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

vi.mock('../../src/hooks/useChatList', () => ({
  default: () => ({
    // The paged history also has the pinned chat
    chats: [chat('a', 'Pinned plan', true), chat('b', 'Daily notes')],
    pinnedChats: [chat('a', 'Pinned plan', true)],
    setChatPinned: vi.fn(),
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
