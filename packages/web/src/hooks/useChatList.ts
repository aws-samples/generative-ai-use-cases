import { produce } from 'immer';
import useChatApi from './useChatApi';
import { Chat } from 'generative-ai-use-cases';
import usePagination from './usePagination';
import { decomposeId } from '../utils/ChatUtils';

const useChatList = (revalidateFirstPage = true) => {
  const {
    listChats,
    deleteChat: deleteChatApi,
    deleteAllChats: deleteAllChatsApi,
    updateTitle,
    listPinnedChats,
    updateChatPin,
  } = useChatApi();
  const { data: pinnedData, mutate: mutatePinned } = listPinnedChats();
  const pinnedChats = pinnedData ?? [];
  const {
    data,
    flattenData: chats,
    mutate,
    isLoading,
    isValidating,
    error,
    size,
    setSize,
    canLoadMore,
    loadMore,
  } = usePagination(listChats(revalidateFirstPage));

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

    return deleteChatApi(chatId).finally(() => {
      mutate();
      mutatePinned();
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

    return deleteAllChatsApi().finally(() => {
      mutate();
      mutatePinned();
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

    return updateTitle(chatId, title).finally(() => {
      mutate();
      mutatePinned();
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
    isValidating,
    error,
    size,
    setSize,
    chats,
    pinnedChats,
    setChatPinned,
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
