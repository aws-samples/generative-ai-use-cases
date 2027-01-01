import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Menu } from '@headlessui/react';
import {
  PiDotsThreeBold,
  PiFolderSimple,
  PiPencilLine,
  PiPushPin,
  PiPushPinSlash,
  PiTrash,
} from 'react-icons/pi';
import { useTranslation } from 'react-i18next';

type Props = {
  pinned: boolean;
  /** Not given where pinning is not offered; the item is left out. */
  onPin?: () => void;
  /** Not given where folders are not offered; the item is left out. */
  onMoveToFolder?: () => void;
  onRename: () => void;
  onDelete: () => void;
};

// Room the menu needs below the button before it opens upwards instead
const MENU_HEIGHT = 160;

type Position = { top?: number; bottom?: number; right: number };

/**
 * The "..." button of a history item and its menu (pin, move to a folder,
 * rename, delete), also used for a folder (rename, delete).
 * The history scrolls and hides what overflows it, so the menu is drawn on
 * the body at the button's position.
 */
const ChatListItemMenu: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<Position>();

  const place = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const right = window.innerWidth - rect.right;
    setPosition(
      rect.bottom + MENU_HEIGHT > window.innerHeight
        ? { bottom: window.innerHeight - rect.top + 4, right }
        : { top: rect.bottom + 4, right }
    );
  }, []);

  // The history item is a link: a click on the button or in the menu must not
  // also open the chat. This runs on wrappers, after Headless UI has handled
  // the click, because Headless UI skips its own handler once the default is
  // prevented.
  const stop = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const items = [
    ...(props.onPin
      ? [
          {
            key: 'pin',
            label: props.pinned ? t('chat.unpin') : t('chat.pin'),
            icon: props.pinned ? <PiPushPinSlash /> : <PiPushPin />,
            onClick: props.onPin,
          },
        ]
      : []),
    ...(props.onMoveToFolder
      ? [
          {
            key: 'folder',
            label: t('chat.move_to_folder'),
            icon: <PiFolderSimple />,
            onClick: props.onMoveToFolder,
          },
        ]
      : []),
    {
      key: 'rename',
      label: t('chat.rename'),
      icon: <PiPencilLine />,
      onClick: props.onRename,
    },
    {
      key: 'delete',
      label: t('common.delete'),
      icon: <PiTrash />,
      onClick: props.onDelete,
      danger: true,
    },
  ];

  return (
    <Menu>
      {({ open }) => (
        <>
          <span className="flex" onClick={stop}>
            <Menu.Button
              ref={buttonRef}
              title={t('chat.more_actions')}
              aria-label={t('chat.more_actions')}
              className="flex items-center justify-center rounded-full p-1 text-xl hover:shadow hover:brightness-75"
              onClick={place}
              onKeyDown={place}>
              <PiDotsThreeBold />
            </Menu.Button>
          </span>
          {open && (
            <MenuItems position={position} onMove={place} onEvent={stop}>
              {items.map((item) => (
                <Menu.Item key={item.key}>
                  {({ active }) => (
                    <button
                      className={`flex w-full items-center gap-2 rounded px-3 py-1.5 text-left text-sm ${
                        active ? 'bg-gray-100' : ''
                      } ${item.danger ? 'text-red-600' : 'text-gray-800'}`}
                      onClick={item.onClick}>
                      {item.icon}
                      {item.label}
                    </button>
                  )}
                </Menu.Item>
              ))}
            </MenuItems>
          )}
        </>
      )}
    </Menu>
  );
};

const MenuItems: React.FC<{
  position?: Position;
  onMove: () => void;
  onEvent: (e: React.SyntheticEvent) => void;
  children: React.ReactNode;
}> = ({ position, onMove, onEvent, children }) => {
  // Follow the button while the history scrolls or the window is resized
  useLayoutEffect(() => {
    window.addEventListener('scroll', onMove, true);
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [onMove]);

  return createPortal(
    // React passes events from a portal on to the link around the button
    <div onClick={onEvent}>
      <Menu.Items
        static
        style={position}
        className="fixed z-50 min-w-40 rounded-md border border-gray-200 bg-white p-1 shadow-lg focus:outline-none">
        {children}
      </Menu.Items>
    </div>,
    document.body
  );
};

export default ChatListItemMenu;
