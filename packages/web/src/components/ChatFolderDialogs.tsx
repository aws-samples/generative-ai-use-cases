import React, { useEffect, useState } from 'react';
import { PiCheck, PiFolderSimple, PiFolderSimpleMinus } from 'react-icons/pi';
import { useTranslation } from 'react-i18next';
import { Chat, ChatFolder } from 'generative-ai-use-cases';
import Button from './Button';
import ModalDialog from './ModalDialog';

const MAX_NAME_LENGTH = 100;

/** A folder name field that submits on Enter. */
const FolderNameInput: React.FC<{
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}> = ({ value, onChange, onSubmit }) => {
  const { t } = useTranslation();
  return (
    <input
      type="text"
      autoFocus
      aria-label={t('chat.folder_name')}
      placeholder={t('chat.folder_name')}
      maxLength={MAX_NAME_LENGTH}
      className="w-full rounded border border-black/30 p-1.5 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        // Not while an input method is composing the text
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSubmit();
        }
      }}
    />
  );
};

/** Choose a folder for a chat, take it out of its folder, or make a folder. */
export const DialogMoveChatToFolder: React.FC<{
  isOpen: boolean;
  chat?: Chat;
  /** The folder the chat is in now, if any. */
  currentFolderId?: string;
  folders: ChatFolder[];
  onMove: (folderId: string | null) => void;
  onCreateAndMove: (name: string) => void;
  onClose: () => void;
}> = (props) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');

  useEffect(() => {
    if (props.isOpen) setName('');
  }, [props.isOpen]);

  const create = () => {
    if (name.trim()) props.onCreateAndMove(name.trim());
  };

  return (
    <ModalDialog
      isOpen={props.isOpen}
      title={t('chat.move_to_folder')}
      panelClassName="max-w-md"
      onClose={props.onClose}>
      <div className="mb-2 truncate">{props.chat?.title}</div>
      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {props.folders.map((folder) => {
          const current = folder.folderId === props.currentFolderId;
          return (
            <button
              key={folder.folderId}
              className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-gray-100 disabled:cursor-default"
              disabled={current}
              onClick={() => props.onMove(folder.folderId)}>
              <PiFolderSimple className="shrink-0" />
              <span className="flex-1 truncate">{folder.name}</span>
              {current && (
                <PiCheck
                  className="shrink-0"
                  aria-label={t('chat.current_folder')}
                />
              )}
            </button>
          );
        })}
        {props.currentFolderId && (
          <button
            className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-gray-100"
            onClick={() => props.onMove(null)}>
            <PiFolderSimpleMinus className="shrink-0" />
            {t('chat.remove_from_folder')}
          </button>
        )}
      </div>
      <div className="mt-4 border-t pt-3">
        <div className="mb-1 text-xs">{t('chat.new_folder')}</div>
        <div className="flex gap-2">
          <FolderNameInput value={name} onChange={setName} onSubmit={create} />
          <Button
            className="shrink-0 px-3"
            disabled={!name.trim()}
            onClick={create}>
            {t('chat.create_and_move')}
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
};

/** Name a new folder, or rename one. */
export const DialogChatFolderName: React.FC<{
  isOpen: boolean;
  title: string;
  initialName?: string;
  onSave: (name: string) => void;
  onClose: () => void;
}> = (props) => {
  const { t } = useTranslation();
  const [name, setName] = useState('');

  useEffect(() => {
    if (props.isOpen) setName(props.initialName ?? '');
  }, [props.isOpen, props.initialName]);

  const save = () => {
    if (name.trim()) props.onSave(name.trim());
  };

  return (
    <ModalDialog
      isOpen={props.isOpen}
      title={props.title}
      panelClassName="max-w-md"
      onClose={props.onClose}>
      <FolderNameInput value={name} onChange={setName} onSubmit={save} />
      <div className="mt-4 flex justify-end gap-2">
        <Button outlined onClick={props.onClose} className="p-2">
          {t('common.cancel')}
        </Button>
        <Button className="p-2" disabled={!name.trim()} onClick={save}>
          {t('common.save')}
        </Button>
      </div>
    </ModalDialog>
  );
};

/** Confirm deleting a folder; its chats are kept. */
export const DialogConfirmDeleteChatFolder: React.FC<{
  isOpen: boolean;
  folder?: ChatFolder;
  onDelete: () => void;
  onClose: () => void;
}> = (props) => {
  const { t } = useTranslation();
  return (
    <ModalDialog
      isOpen={props.isOpen}
      title={t('chat.delete_folder')}
      panelClassName="max-w-md"
      onClose={props.onClose}>
      <div>
        {t('chat.delete_folder_confirmation', { name: props.folder?.name })}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button outlined onClick={props.onClose} className="p-2">
          {t('common.cancel')}
        </Button>
        <Button onClick={props.onDelete} className="bg-red-500 p-2 text-white">
          {t('common.delete')}
        </Button>
      </div>
    </ModalDialog>
  );
};
