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

  /** Show a change to the folders before the API has made it. */
  const updateFolders = (
    update: (folders: ChatFolderWithChats[]) => ChatFolderWithChats[]
  ) => mutateFolders((current) => update(current ?? []), { revalidate: false });
  /** The same for a change to the chats of every folder. */
  const updateFolderChats = (update: (chats: Chat[]) => Chat[]) =>
    updateFolders((fs) => fs.map((f) => ({ ...f, chats: update(f.chats) })));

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

    updateFolderChats((cs) => cs.filter((c) => c.chatId !== `chat#${chatId}`));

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
    updateFolderChats(() => []);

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

    updateFolderChats((cs) =>
      cs.map((c) => (c.chatId === `chat#${chatId}` ? { ...c, title } : c))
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
    updateFolders((fs) => [...fs, { ...folder, chats: [] }]);
    if (chat) {
      await moveChatToFolder(chat, folder.folderId);
    } else {
      mutateFolders();
    }
    return folder;
  };

  const renameFolder = async (folderId: string, name: string) => {
    updateFolders((fs) =>
      fs.map((f) => (f.folderId === folderId ? { ...f, name } : f))
    );
    return renameChatFolder(folderId, name).finally(() => {
      mutateFolders();
    });
  };

  /** Delete a folder; its chats go back to the history by date. */
  const deleteFolder = async (folderId: string) => {
    updateFolders((fs) => fs.filter((f) => f.folderId !== folderId));
    return deleteChatFolder(folderId).finally(() => {
      mutateFolders();
    });
  };

  /** Put a chat in a folder, or take it out of its folder with `null`. */
  const moveChatToFolder = async (chat: Chat, folderId: string | null) => {
    updateFolders((fs) =>
      fs.map((f) => {
        const chats = f.chats.filter((c) => c.chatId !== chat.chatId);
        return {
          ...f,
          chats: f.folderId === folderId ? [chat, ...chats] : chats,
        };
      })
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
