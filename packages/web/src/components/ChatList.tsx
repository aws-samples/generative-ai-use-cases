import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { PiPlus } from 'react-icons/pi';
import { BaseProps } from '../@types/common';
import useChatList from '../hooks/useChatList';
import { useNavigate, useParams } from 'react-router-dom';
import ChatListItem from './ChatListItem';
import { decomposeId } from '../utils/ChatUtils';
import { useTranslation } from 'react-i18next';
import { Chat, ChatFolder } from 'generative-ai-use-cases';
import ChatFolderItem from './ChatFolderItem';
import {
  DialogChatFolderName,
  DialogConfirmDeleteChatFolder,
  DialogMoveChatToFolder,
} from './ChatFolderDialogs';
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
  const {
    chats,
    pinnedChats,
    setChatPinned,
    folders,
    createFolder,
    renameFolder,
    deleteFolder,
    moveChatToFolder,
    loading,
    deleteChat,
    updateChatTitle,
    canLoadMore,
    loadMore,
  } = useChatList();
  const { chatId } = useParams();
  const navigate = useNavigate();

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

  // The chat whose folder is being chosen, and the folder being named or deleted
  const [moveTarget, setMoveTarget] = useState<Chat>();
  const [nameDialog, setNameDialog] = useState<
    { mode: 'create' } | { mode: 'rename'; folder: ChatFolder }
  >();
  const [deleteTarget, setDeleteTarget] = useState<ChatFolder>();
  const [openFolderIds, setOpenFolderIds] = useState<Set<string>>(new Set());

  const onMoveToFolder = useCallback((chat: Chat) => setMoveTarget(chat), []);

  const folderIdOfChat = useMemo(
    () =>
      new Map(
        folders.flatMap((f) => f.chats.map((c) => [c.chatId, f.folderId]))
      ),
    [folders]
  );

  // Open the folder of the chat that is opened, so it can be seen in the list
  const activeFolderId = folderIdOfChat.get(`chat#${chatId}`);
  useEffect(() => {
    if (activeFolderId) {
      setOpenFolderIds((ids) =>
        ids.has(activeFolderId) ? ids : new Set(ids).add(activeFolderId)
      );
    }
  }, [activeFolderId]);

  const toggleFolder = useCallback((folderId: string) => {
    setOpenFolderIds((ids) => {
      const next = new Set(ids);
      if (!next.delete(folderId)) next.add(folderId);
      return next;
    });
  }, []);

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

  // Each folder lists its chats, newest activity first. A pinned chat is
  // listed once, in the pinned section. While searching, only folders with a
  // matching chat are listed.
  const searchedFolders = useMemo(() => {
    const loaded = new Map(chats.map((c) => [c.chatId, c]));
    const pinnedIds = new Set(pinnedChats.map((c) => c.chatId));
    return folders
      .map((folder) => ({
        folder,
        chats: sortChatsByActivity(
          folder.chats
            .map((c) => loaded.get(c.chatId) ?? c)
            .filter((c) => !pinnedIds.has(c.chatId) && matchesSearch(c))
        ),
      }))
      .filter((f) => props.searchWords.length === 0 || f.chats.length > 0);
  }, [chats, pinnedChats, folders, matchesSearch, props.searchWords.length]);

  // A chat in a folder is listed in its folder, not by date
  const searchedChats = useMemo(() => {
    const pinnedIds = new Set(pinnedChats.map((c) => c.chatId));
    return chats.filter(
      (c) =>
        !pinnedIds.has(c.chatId) &&
        !folderIdOfChat.has(c.chatId) &&
        matchesSearch(c)
    );
  }, [chats, pinnedChats, folderIdOfChat, matchesSearch]);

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
                  onMoveToFolder={onMoveToFolder}
                  highlightWords={props.searchWords}
                />
              );
            })}
          </>
        )}
        {searchedFolders.length > 0 && (
          <>
            <div className="mt-2 flex w-full items-center justify-between px-2 first:mt-0">
              <div
                role="heading"
                aria-level={3}
                className="text-xs text-gray-400">
                {t('chat.history_folders')}
              </div>
              <button
                className="rounded p-0.5 text-xs text-gray-400 hover:text-white"
                title={t('chat.new_folder')}
                aria-label={t('chat.new_folder')}
                onClick={() => setNameDialog({ mode: 'create' })}>
                <PiPlus />
              </button>
            </div>
            {searchedFolders.map(({ folder, chats: folderChats }) => (
              <ChatFolderItem
                key={folder.folderId}
                folder={folder}
                count={folderChats.length}
                // While searching, the folders with a match are open
                open={
                  props.searchWords.length > 0 ||
                  openFolderIds.has(folder.folderId)
                }
                onToggle={() => toggleFolder(folder.folderId)}
                onRename={() => setNameDialog({ mode: 'rename', folder })}
                onDelete={() => setDeleteTarget(folder)}>
                {folderChats.map((chat) => {
                  const _chatId = decomposeId(chat.chatId);
                  return (
                    <ChatListItem
                      key={_chatId}
                      className={`${props.className && ''}`}
                      active={chatId === _chatId}
                      chat={chat}
                      onDelete={onDelete}
                      onUpdateTitle={onUpdateTitle}
                      onPin={onPin}
                      onMoveToFolder={onMoveToFolder}
                      highlightWords={props.searchWords}
                    />
                  );
                })}
              </ChatFolderItem>
            ))}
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
                  onMoveToFolder={onMoveToFolder}
                  highlightWords={props.searchWords}
                />
              );
            })}
          </React.Fragment>
        ))}
        {canLoadMore && !loading && (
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
        {loading &&
          new Array(10)
            .fill('')
            .map((_, idx) => (
              <div
                key={idx}
                className="bg-aws-sky/20 my-1 h-6 w-full animate-pulse rounded"></div>
            ))}
      </div>
      <DialogMoveChatToFolder
        isOpen={!!moveTarget}
        chat={moveTarget}
        currentFolderId={
          moveTarget ? folderIdOfChat.get(moveTarget.chatId) : undefined
        }
        folders={folders}
        onMove={(folderId) => {
          if (moveTarget) moveChatToFolder(moveTarget, folderId);
          setMoveTarget(undefined);
        }}
        onCreateAndMove={(name) => {
          if (moveTarget) createFolder(name, moveTarget);
          setMoveTarget(undefined);
        }}
        onClose={() => setMoveTarget(undefined)}
      />
      <DialogChatFolderName
        isOpen={!!nameDialog}
        title={
          nameDialog?.mode === 'rename'
            ? t('chat.rename_folder')
            : t('chat.new_folder')
        }
        initialName={
          nameDialog?.mode === 'rename' ? nameDialog.folder.name : ''
        }
        onSave={(name) => {
          if (nameDialog?.mode === 'rename') {
            renameFolder(nameDialog.folder.folderId, name);
          } else {
            createFolder(name);
          }
          setNameDialog(undefined);
        }}
        onClose={() => setNameDialog(undefined)}
      />
      <DialogConfirmDeleteChatFolder
        isOpen={!!deleteTarget}
        folder={deleteTarget}
        onDelete={() => {
          if (deleteTarget) deleteFolder(deleteTarget.folderId);
          setDeleteTarget(undefined);
        }}
        onClose={() => setDeleteTarget(undefined)}
      />
    </>
  );
};

export default ChatList;
