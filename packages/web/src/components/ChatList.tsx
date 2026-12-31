import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { BaseProps } from '../@types/common';
import useChatList from '../hooks/useChatList';
import { useNavigate, useParams } from 'react-router-dom';
import ChatListItem from './ChatListItem';
import { decomposeId } from '../utils/ChatUtils';
import { useTranslation } from 'react-i18next';
import { Chat } from 'generative-ai-use-cases';
import {
  chatHistoryGroupKey,
  getChatActivityDate,
  getChatHistoryGroup,
  sortChatsByActivity,
} from '../utils/chatHistoryGroup';

type Props = BaseProps & {
  searchWords: string[];
};

const ChatList: React.FC<Props> = (props) => {
  const { t, i18n } = useTranslation();
  const searching = props.searchWords.length > 0;
  const [searchEnabled, setSearchEnabled] = useState(false);
  const {
    chats,
    pinnedChats,
    setChatPinned,
    loading,
    isValidating,
    error,
    size,
    setSize,
    mutate,
    deleteChat,
    updateChatTitle,
    canLoadMore,
    loadMore,
  } = useChatList(!searching);
  const { chatId } = useParams();
  const navigate = useNavigate();
  const browsingSize = useRef(size);
  const expandedForSearch = useRef(false);

  useEffect(() => {
    if (!searching) browsingSize.current = size;
  }, [searching, size]);

  useEffect(() => {
    if (!searching) return;

    // Restore the browsing list on exit. SWR retains individual pages in its cache.
    const previousSize = browsingSize.current;
    return () => {
      if (expandedForSearch.current) {
        expandedForSearch.current = false;
        void setSize(previousSize);
      }
    };
  }, [searching, setSize]);

  useEffect(() => {
    if (!searching) {
      setSearchEnabled(false);
      return;
    }
    const timer = window.setTimeout(() => setSearchEnabled(true), 250);
    return () => window.clearTimeout(timer);
  }, [searching]);

  useEffect(() => {
    if (
      searching &&
      searchEnabled &&
      canLoadMore &&
      !loading &&
      !isValidating &&
      !error
    ) {
      expandedForSearch.current = true;
      loadMore();
    }
  }, [
    searching,
    searchEnabled,
    canLoadMore,
    loading,
    isValidating,
    error,
    loadMore,
  ]);

  const onDelete = useCallback(
    async (_chatId: string) => {
      navigate('/chat');
      return await deleteChat(_chatId).catch(() => {
        navigate(`/chat/${_chatId}`);
      });
    },
    [deleteChat, navigate]
  );

  const onUpdateTitle = useCallback(
    (_chatId: string, title: string) => {
      return updateChatTitle(_chatId, title);
    },
    [updateChatTitle]
  );

  const onPin = useCallback(
    (chat: Chat, pinned: boolean) => setChatPinned(chat, pinned),
    [setChatPinned]
  );

  const matchesSearch = useCallback(
    (c: Chat) =>
      // OR search
      props.searchWords.length === 0 ||
      props.searchWords.some((w) =>
        c.title.toLowerCase().includes(w.toLowerCase())
      ),
    [props.searchWords]
  );

  // Pinned chats are listed on their own at the top, newest activity first
  // The pinned list is fetched once, so a pinned chat that is also on a loaded
  // page of the history takes the page's copy, which follows new messages
  const searchedPinnedChats = useMemo(() => {
    const loaded = new Map(chats.map((c) => [c.chatId, c]));
    return sortChatsByActivity(
      pinnedChats.map((c) => loaded.get(c.chatId) ?? c).filter(matchesSearch)
    );
  }, [chats, pinnedChats, matchesSearch]);

  const searchedChats = useMemo(() => {
    const pinnedIds = new Set(pinnedChats.map((c) => c.chatId));
    return chats.filter((c) => !pinnedIds.has(c.chatId) && matchesSearch(c));
  }, [chats, pinnedChats, matchesSearch]);

  // Sorted by last activity, so consecutive chats share a section.
  const groupedChats = useMemo(() => {
    const now = new Date();
    const monthFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
      year: 'numeric',
      month: 'long',
    });
    // Each chat also shows a short date: the time for today, the day otherwise.
    const timeFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
      hour: '2-digit',
      minute: '2-digit',
    });
    const dayFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
      month: 'numeric',
      day: 'numeric',
    });
    const groups: {
      key: string;
      label: string;
      chats: { chat: Chat; dateLabel?: string }[];
    }[] = [];
    for (const chat of sortChatsByActivity(searchedChats)) {
      const activityDate = getChatActivityDate(chat);
      const group = getChatHistoryGroup(activityDate, now);
      const key = chatHistoryGroupKey(group);
      if (groups.length === 0 || groups[groups.length - 1].key !== key) {
        const label =
          group.kind === 'month'
            ? monthFormat.format(new Date(group.year, group.month - 1))
            : {
                today: t('chat.history_today'),
                yesterday: t('chat.history_yesterday'),
                last_7_days: t('chat.history_last_7_days'),
                last_30_days: t('chat.history_last_30_days'),
              }[group.kind];
        groups.push({ key, label, chats: [] });
      }
      const active = new Date(Number(activityDate));
      const dateLabel = isNaN(active.getTime())
        ? undefined
        : (group.kind === 'today' ? timeFormat : dayFormat).format(active);
      groups[groups.length - 1].chats.push({ chat, dateLabel });
    }
    return groups;
  }, [searchedChats, t, i18n.resolvedLanguage]);

  return (
    <>
      <div
        className={`${
          props.className ?? ''
        } flex flex-col items-start gap-0.5 overflow-x-hidden`}>
        {searchedPinnedChats.length > 0 && (
          <>
            <div
              role="heading"
              aria-level={3}
              className="mt-2 px-2 text-xs text-gray-400 first:mt-0">
              {t('chat.history_pinned')}
            </div>
            {searchedPinnedChats.map((chat) => {
              const _chatId = decomposeId(chat.chatId);
              return (
                <ChatListItem
                  key={_chatId}
                  className={`${props.className && ''}`}
                  active={chatId === _chatId}
                  chat={{ ...chat, pinned: true }}
                  onDelete={onDelete}
                  onUpdateTitle={onUpdateTitle}
                  onPin={onPin}
                  highlightWords={props.searchWords}
                />
              );
            })}
          </>
        )}
        {groupedChats.map(({ key, label, chats: groupChats }) => (
          <React.Fragment key={key}>
            <div
              role="heading"
              aria-level={3}
              className="mt-2 px-2 text-xs text-gray-400 first:mt-0">
              {label}
            </div>
            {groupChats.map(({ chat, dateLabel }) => {
              const _chatId = decomposeId(chat.chatId);
              return (
                <ChatListItem
                  key={_chatId}
                  className={`${props.className && ''}`}
                  active={chatId === _chatId}
                  chat={chat}
                  dateLabel={dateLabel}
                  onDelete={onDelete}
                  onUpdateTitle={onUpdateTitle}
                  onPin={onPin}
                  highlightWords={props.searchWords}
                />
              );
            })}
          </React.Fragment>
        ))}
        {!searching && !error && canLoadMore && !loading && (
          <div className="my-2 flex w-full justify-center">
            <button
              className="hover:underline"
              onClick={() => {
                loadMore();
              }}>
              {t('common.load_more')}
            </button>
          </div>
        )}
        {error && (
          <div className="my-2 px-2">
            <p role="alert">
              {t(searching ? 'chat.search_history_error' : 'common.error')}
            </p>
            <button
              type="button"
              className="hover:underline"
              onClick={() => void mutate()}>
              {t('chat.search_history_retry')}
            </button>
          </div>
        )}
        {searching && !error && (canLoadMore || loading || isValidating) && (
          <p className="my-2 px-2" role="status">
            {t('common.loading')}
          </p>
        )}
        {searching &&
          !error &&
          !canLoadMore &&
          !loading &&
          !isValidating &&
          searchedPinnedChats.length === 0 &&
          searchedChats.length === 0 && (
            <p className="my-2 px-2" role="status">
              {t('chat.search_history_empty')}
            </p>
          )}
        {!searching &&
          loading &&
          new Array(10)
            .fill('')
            .map((_, idx) => (
              <div
                key={idx}
                className="bg-aws-sky/20 my-1 h-6 w-full animate-pulse rounded"></div>
            ))}
      </div>
    </>
  );
};

export default ChatList;
