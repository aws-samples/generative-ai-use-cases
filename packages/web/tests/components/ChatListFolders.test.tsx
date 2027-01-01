import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ChatList from '../../src/components/ChatList';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${Object.values(opts).join(':')}` : key,
    i18n: { language: 'ja', resolvedLanguage: 'ja' },
  }),
}));

// Headless UI's dialog watches its size with ResizeObserver, which jsdom does not have
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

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

const state = vi.hoisted(() => ({
  chats: [] as unknown[],
  pinnedChats: [] as unknown[],
  folders: [] as unknown[],
  moveChatToFolder: vi.fn(),
  createFolder: vi.fn(),
  renameFolder: vi.fn(),
  deleteFolder: vi.fn(),
}));

vi.mock('../../src/hooks/useChatList', () => ({
  default: () => ({
    chats: state.chats,
    pinnedChats: state.pinnedChats,
    setChatPinned: vi.fn(),
    folders: state.folders,
    createFolder: state.createFolder,
    renameFolder: state.renameFolder,
    deleteFolder: state.deleteFolder,
    moveChatToFolder: state.moveChatToFolder,
    loading: false,
    deleteChat: vi.fn(),
    updateChatTitle: vi.fn(),
    canLoadMore: false,
    loadMore: vi.fn(),
  }),
}));

const renderList = (searchWords: string[] = [], path = '/chat') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/chat" element={<ChatList searchWords={searchWords} />} />
        <Route
          path="/chat/:chatId"
          element={<ChatList searchWords={searchWords} />}
        />
      </Routes>
    </MemoryRouter>
  );

/** The "..." button of the history item of the chat with this title. */
const itemMenu = (title: string) =>
  within(screen.getByRole('link', { name: new RegExp(title) })).getByLabelText(
    'chat.more_actions'
  );

const folderButton = (name: string) =>
  screen.getByRole('button', { name: new RegExp(name) });

describe('ChatList folders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.chats = [
      chat('a', 'Budget draft'),
      chat('b', 'Daily notes'),
      chat('c', 'Pinned plan', true),
    ];
    state.pinnedChats = [chat('c', 'Pinned plan', true)];
    state.folders = [
      {
        folderId: 'f1',
        name: 'Project X',
        createdAt: '1',
        chats: [chat('a', 'Budget draft'), chat('c', 'Pinned plan', true)],
      },
      { folderId: 'f2', name: 'Empty', createdAt: '2', chats: [] },
    ];
  });

  it('lists the folders closed, and their chats not by date', () => {
    renderList();
    expect(screen.getByText('chat.history_folders')).toBeTruthy();
    expect(folderButton('Project X').getAttribute('aria-expanded')).toBe(
      'false'
    );
    expect(screen.queryByText('Budget draft')).toBeNull();
    expect(screen.getByText('Daily notes')).toBeTruthy();
  });

  it('opens a folder to show its chats, but a pinned chat only once', () => {
    renderList();
    fireEvent.click(folderButton('Project X'));
    expect(screen.getByText('Budget draft')).toBeTruthy();
    // The pinned chat is in the folder, but listed in the pinned section only
    expect(screen.getAllByText('Pinned plan')).toHaveLength(1);
    expect(
      within(folderButton('Project X')).getByText('1', { exact: true })
    ).toBeTruthy();
  });

  it('opens the folder of the chat that is open', () => {
    renderList([], '/chat/a');
    expect(folderButton('Project X').getAttribute('aria-expanded')).toBe(
      'true'
    );
    expect(screen.getByText('Budget draft')).toBeTruthy();
  });

  it('shows only folders with a match while searching, open', () => {
    renderList(['budget']);
    expect(folderButton('Project X').getAttribute('aria-expanded')).toBe(
      'true'
    );
    // The match is highlighted, so the title is split into parts
    expect(screen.getByRole('link', { name: /Budget draft/ })).toBeTruthy();
    expect(screen.queryByText('Empty')).toBeNull();
  });

  it('hides the section when the user has no folders', () => {
    state.folders = [];
    renderList();
    expect(screen.queryByText('chat.history_folders')).toBeNull();
    expect(screen.getByText('Budget draft')).toBeTruthy();
  });

  it('moves the open chat to a folder from its menu', () => {
    renderList([], '/chat/b');
    fireEvent.click(itemMenu('Daily notes'));
    fireEvent.click(screen.getByText('chat.move_to_folder'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('Project X'));
    expect(state.moveChatToFolder).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: 'chat#b' }),
      'f1'
    );
  });

  it('makes a folder and moves the chat into it', () => {
    renderList([], '/chat/b');
    fireEvent.click(itemMenu('Daily notes'));
    fireEvent.click(screen.getByText('chat.move_to_folder'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('chat.folder_name'), {
      target: { value: '  Travel  ' },
    });
    fireEvent.click(within(dialog).getByText('chat.create_and_move'));
    expect(state.createFolder).toHaveBeenCalledWith(
      'Travel',
      expect.objectContaining({ chatId: 'chat#b' })
    );
  });

  it('offers to take a chat out of its folder', () => {
    renderList([], '/chat/a');
    fireEvent.click(itemMenu('Budget draft'));
    fireEvent.click(screen.getByText('chat.move_to_folder'));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByText('chat.remove_from_folder'));
    expect(state.moveChatToFolder).toHaveBeenCalledWith(
      expect.objectContaining({ chatId: 'chat#a' }),
      null
    );
  });

  it('deletes a folder after confirming', () => {
    renderList();
    const row = folderButton('Project X').parentElement as HTMLElement;
    fireEvent.click(within(row).getByLabelText('chat.more_actions'));
    fireEvent.click(screen.getByText('common.delete'));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('chat.delete_folder_confirmation:Project X')
    ).toBeTruthy();
    fireEvent.click(within(dialog).getByText('common.delete'));
    expect(state.deleteFolder).toHaveBeenCalledWith('f1');
  });
});
