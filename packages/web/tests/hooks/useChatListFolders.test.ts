import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

const chat = (id: string, title: string) => ({
  id: 'user#u-1',
  createdDate: '1',
  updatedDate: '1',
  chatId: `chat#${id}`,
  usecase: '/chat',
  title,
});
const folder = (folderId: string, name: string, chats: unknown[]) => ({
  folderId,
  name,
  createdAt: '1',
  chats,
});
let folders = [
  folder('f1', 'Project X', [chat('a', 'Plan')]),
  folder('f2', 'Travel', []),
];
// What the list showed after each change, as SWR would apply it
let shown: (typeof folders)[] = [];
const mutateFolders = vi.fn(
  (update?: (fs: typeof folders) => typeof folders) => {
    if (update) {
      folders = update(folders);
      shown.push(folders);
    }
  }
);
const api = {
  listChats: vi.fn(),
  deleteChat: vi.fn(() => Promise.resolve()),
  deleteAllChats: vi.fn(() => Promise.resolve()),
  updateTitle: vi.fn(() => Promise.resolve()),
  updateChatPin: vi.fn(() => Promise.resolve()),
  listPinnedChats: () => ({ data: [], mutate: vi.fn() }),
  listChatFolders: () => ({ data: folders, mutate: mutateFolders }),
  createChatFolder: vi.fn((name: string) =>
    Promise.resolve({ folderId: 'f3', name, createdAt: '3' })
  ),
  renameChatFolder: vi.fn(() => Promise.resolve()),
  deleteChatFolder: vi.fn(() => Promise.resolve()),
  updateChatFolderOfChat: vi.fn(() => Promise.resolve()),
};

vi.mock('../../src/hooks/useChatApi', () => ({ default: () => api }));
vi.mock('../../src/hooks/usePagination', () => ({
  default: () => ({
    data: [{ data: [] }],
    flattenData: [],
    mutate: vi.fn(),
    isLoading: false,
    canLoadMore: false,
    loadMore: vi.fn(),
  }),
}));

import useChatList from '../../src/hooks/useChatList';

const names = (fs: { name: string; chats: { chatId: string }[] }[]) =>
  fs.map((f) => [f.name, f.chats.map((c) => c.chatId)]);

describe('useChatList: the folders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    shown = [];
    folders = [
      folder('f1', 'Project X', [chat('a', 'Plan')]),
      folder('f2', 'Travel', []),
    ];
  });

  it('move a chat from one folder to another before the call returns', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.moveChatToFolder(chat('a', 'Plan'), 'f2'));
    expect(names(shown[0])).toEqual([
      ['Project X', []],
      ['Travel', ['chat#a']],
    ]);
    expect(api.updateChatFolderOfChat).toHaveBeenCalledWith('a', 'f2');
    // and read again afterwards
    expect(mutateFolders).toHaveBeenLastCalledWith();
  });

  it('take a chat out of its folder with null', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.moveChatToFolder(chat('a', 'Plan'), null));
    expect(names(shown[0])).toEqual([
      ['Project X', []],
      ['Travel', []],
    ]);
    expect(api.updateChatFolderOfChat).toHaveBeenCalledWith('a', null);
  });

  it('make a folder and put the chat in it', async () => {
    const { result } = renderHook(() => useChatList());
    await act(async () => {
      await result.current.createFolder('Ideas', chat('b', 'Notes'));
    });
    expect(api.createChatFolder).toHaveBeenCalledWith('Ideas');
    expect(api.updateChatFolderOfChat).toHaveBeenCalledWith('b', 'f3');
    expect(names(shown[shown.length - 1])).toEqual([
      ['Project X', ['chat#a']],
      ['Travel', []],
      ['Ideas', ['chat#b']],
    ]);
  });

  it('keep the folders but empty them when all chats are deleted', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.deleteAllChats());
    expect(names(shown[0])).toEqual([
      ['Project X', []],
      ['Travel', []],
    ]);
  });

  it('drop a deleted chat from its folder', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.deleteChat('a'));
    expect(names(shown[0])[0]).toEqual(['Project X', []]);
  });

  it('remove a deleted folder before the call returns', async () => {
    const { result } = renderHook(() => useChatList());
    await act(() => result.current.deleteFolder('f1'));
    expect(names(shown[0])).toEqual([['Travel', []]]);
    expect(api.deleteChatFolder).toHaveBeenCalledWith('f1');
  });
});
