import React from 'react';
import {
  PiCaretDown,
  PiCaretRight,
  PiFolderSimple,
  PiFolderSimpleDashed,
} from 'react-icons/pi';
import { useTranslation } from 'react-i18next';
import { ChatFolder } from 'generative-ai-use-cases';
import ChatListItemMenu from './ChatListItemMenu';

type Props = {
  folder: ChatFolder;
  count: number;
  open: boolean;
  onToggle: () => void;
  onRename: () => void;
  onDelete: () => void;
  /** The folder's chats, shown when it is open. */
  children: React.ReactNode;
};

/** A folder in the history: a row that opens and closes, and its chats. */
const ChatFolderItem: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  return (
    <>
      <div className="hover:bg-aws-sky group flex h-8 w-full items-center rounded px-2">
        <button
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-sm"
          aria-expanded={props.open}
          onClick={props.onToggle}>
          {props.open ? (
            <PiCaretDown className="shrink-0 text-xs" />
          ) : (
            <PiCaretRight className="shrink-0 text-xs" />
          )}
          {props.count > 0 ? (
            <PiFolderSimple className="shrink-0" />
          ) : (
            <PiFolderSimpleDashed className="shrink-0" />
          )}
          <span className="truncate">{props.folder.name}</span>
          <span
            className="shrink-0 text-xs text-gray-400"
            aria-label={t('chat.folder_chat_count', { count: props.count })}>
            {props.count}
          </span>
        </button>
        <span className="hidden group-focus-within:flex group-hover:flex">
          <ChatListItemMenu
            pinned={false}
            onRename={props.onRename}
            onDelete={props.onDelete}
          />
        </span>
      </div>
      {props.open && (
        <div className="flex w-full flex-col gap-0.5 pl-3">
          {props.children}
        </div>
      )}
    </>
  );
};

export default ChatFolderItem;
