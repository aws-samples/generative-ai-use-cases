import { produce } from 'immer';
import useChatApi from './useChatApi';
import { Chat, ChatFolderWithChats } from 'generative-ai-use-cases';
import usePagination from './usePagination';
import { decomposeId } from '../utils/ChatUtils';

const useChatList = () => {
  const {
    listChats,
    deleteChat: deleteChatApi,
    deleteAllChats: deleteAllChatsApi,
    updateTitle,
    listPinnedChats,
    updateChatPin,
    listChatFolders,
    createChatFolder,
    renameChatFolder,
    deleteChatFolder,
    updateChatFolderOfChat,
  } = useChatApi();
  const { data: pinnedData, mutate: mutatePinned } = listPinnedChats();
  const pinnedChats = pinnedData ?? [];
  const { data: foldersData, mutate: mutateFolders } = listChatFolders();
  const folders: ChatFolderWithChats[] = foldersData ?? [];

  /** The folders with `update` applied to each folder's chats. */
  const mapFolderChats = (update: (chats: Chat[]) => Chat[]) =>
    folders.map((f) => ({ ...f, chats: update(f.chats) }));
  const {
    data,
    flattenData: chats,
    mutate,
    isLoading,
    canLoadMore,
    loadMore,
  } = usePagination(listChats(), 100);

  const deleteChat = async (chatId: string) => {
    mutate(
      produce(data, (draft) => {
        if (data && draft) {
          for (const d in data) {
            const idx = data[d].data.findIndex(
              (c) => c.chatId === `chat#${chatId}`
            );

            if (idx > -1) {
              draft[d].data.splice(idx, 1);
              break;
            }
          }
        }
      }),
      {
        revalidate: false,
      }
    );

    mutateFolders(
      mapFolderChats((cs) => cs.filter((c) => c.chatId !== `chat#${chatId}`)),
      { revalidate: false }
    );

    return deleteChatApi(chatId).finally(() => {
      mutate();
      mutatePinned();
      mutateFolders();
    });
  };

  const deleteAllChats = async () => {
    // Clear all chats from cache optimistically
    mutate(
      produce(data, (draft) => {
        if (data && draft) {
          for (const d in data) {
            draft[d].data = [];
          }
        }
      }),
      {
        revalidate: false,
      }
    );

    mutatePinned([], { revalidate: false });
    // The folders stay, empty
    mutateFolders(
      mapFolderChats(() => []),
      { revalidate: false }
    );

    return deleteAllChatsApi().finally(() => {
      mutate();
      mutatePinned();
      mutateFolders();
    });
  };

  const updateChatTitle = async (chatId: string, title: string) => {
    mutate(
      produce(data, (draft) => {
        if (data && draft) {
          for (const d in data) {
            const idx = data[d].data.findIndex(
              (c) => c.chatId === `chat#${chatId}`
            );

            if (idx > -1) {
              draft[d].data[idx].title = title;
              break;
            }
          }
        }
      }),
      {
        revalidate: false,
      }
    );

    mutatePinned(
      pinnedChats.map((c) =>
        c.chatId === `chat#${chatId}` ? { ...c, title } : c
      ),
      { revalidate: false }
    );

    mutateFolders(
      mapFolderChats((cs) =>
        cs.map((c) => (c.chatId === `chat#${chatId}` ? { ...c, title } : c))
      ),
      { revalidate: false }
    );

    return updateTitle(chatId, title).finally(() => {
      mutate();
      mutatePinned();
      mutateFolders();
    });
  };

  /** Pin a chat to the top of the history, or unpin it. */
  const setChatPinned = async (chat: Chat, pinned: boolean) => {
    const others = pinnedChats.filter((c) => c.chatId !== chat.chatId);
    mutatePinned(pinned ? [{ ...chat, pinned }, ...others] : others, {
      revalidate: false,
    });
    return updateChatPin(decomposeId(chat.chatId) ?? '', pinned).finally(() => {
      mutatePinned();
      mutate();
    });
  };

  /** Make a folder, and put `chat` in it if given. */
  const createFolder = async (name: string, chat?: Chat) => {
    const folder = await createChatFolder(name);
    mutateFolders([...folders, { ...folder, chats: [] }], {
      revalidate: false,
    });
    if (chat) {
      await moveChatToFolder(chat, folder.folderId, [
        ...folders,
        { ...folder, chats: [] },
      ]);
    } else {
      mutateFolders();
    }
    return folder;
  };

  const renameFolder = async (folderId: string, name: string) => {
    mutateFolders(
      folders.map((f) => (f.folderId === folderId ? { ...f, name } : f)),
      { revalidate: false }
    );
    return renameChatFolder(folderId, name).finally(() => {
      mutateFolders();
    });
  };

  /** Delete a folder; its chats go back to the history by date. */
  const deleteFolder = async (folderId: string) => {
    mutateFolders(
      folders.filter((f) => f.folderId !== folderId),
      { revalidate: false }
    );
    return deleteChatFolder(folderId).finally(() => {
      mutateFolders();
    });
  };

  /** Put a chat in a folder, or take it out of its folder with `null`. */
  const moveChatToFolder = async (
    chat: Chat,
    folderId: string | null,
    current: ChatFolderWithChats[] = folders
  ) => {
    mutateFolders(
      current.map((f) => {
        const chats = f.chats.filter((c) => c.chatId !== chat.chatId);
        return {
          ...f,
          chats: f.folderId === folderId ? [chat, ...chats] : chats,
        };
      }),
      { revalidate: false }
    );
    return updateChatFolderOfChat(
      decomposeId(chat.chatId) ?? '',
      folderId
    ).finally(() => {
      mutateFolders();
    });
  };

  const getChatTitle = (chatId: string) => {
    const idx =
      chats.findIndex((c: Chat) => c.chatId === `chat#${chatId}`) ?? -1;

    if (idx > -1) {
      return chats[idx].title;
    } else {
      return null;
    }
  };

  return {
    loading: isLoading,
    chats,
    pinnedChats,
    setChatPinned,
    folders,
    createFolder,
    renameFolder,
    deleteFolder,
    moveChatToFolder,
    mutate,
    updateChatTitle,
    deleteChat,
    deleteAllChats,
    getChatTitle,
    canLoadMore,
    loadMore,
  };
};

export default useChatList;
