import React, { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PiCaretDown,
  PiCaretRight,
  PiDownloadSimple,
  PiFile,
  PiFolder,
  PiFolderOpen,
  PiTrash,
} from 'react-icons/pi';

const ROW =
  'group flex cursor-pointer select-none items-center gap-1 rounded py-0.5 pr-1 hover:bg-white/10';

/**
 * A button on a row. It shows on hover, and stays on the selected row, since
 * a touch screen has neither hover nor double click.
 */
const RowButton: React.FC<{
  title: string;
  shown: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}> = ({ title, shown, disabled, onClick, children }) => (
  <button
    className={`rounded p-1 text-white hover:bg-white/20 disabled:opacity-30 ${
      shown ? '' : 'invisible group-hover:visible'
    }`}
    title={title}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onClick();
    }}>
    {children}
  </button>
);

type RowProps = {
  name: string;
  depth: number;
  selected: boolean;
  busy: boolean;
  onDelete: () => void;
};

export const MyFolderRow: React.FC<
  RowProps & {
    open: boolean;
    dropTarget: boolean;
    onToggle: () => void;
    dropProps: React.HTMLAttributes<HTMLDivElement>;
  }
> = ({
  name,
  depth,
  selected,
  busy,
  onDelete,
  open,
  dropTarget,
  onToggle,
  dropProps,
}) => {
  const { t } = useTranslation();
  return (
    <div
      className={`${ROW} ${selected ? 'bg-white/20' : ''} ${
        dropTarget ? 'ring-1 ring-white' : ''
      }`}
      style={{ paddingLeft: `${depth * 12 + 4}px` }}
      onClick={onToggle}
      {...dropProps}>
      {open ? <PiCaretDown /> : <PiCaretRight />}
      {open ? <PiFolderOpen /> : <PiFolder />}
      <span className="flex-1 truncate">{name}</span>
      <RowButton
        title={t('myFiles.delete_folder')}
        shown={selected}
        disabled={busy}
        onClick={onDelete}>
        <PiTrash />
      </RowButton>
    </div>
  );
};

export const MyFileRow: React.FC<
  RowProps & { onSelect: () => void; onDownload: () => void }
> = ({ name, depth, selected, busy, onDelete, onSelect, onDownload }) => {
  const { t } = useTranslation();
  return (
    <div
      className={`${ROW} ${selected ? 'bg-white/20' : ''}`}
      style={{ paddingLeft: `${depth * 12 + 20}px` }}
      title={t('myFiles.download_hint')}
      onClick={onSelect}
      onDoubleClick={onDownload}>
      <PiFile className="shrink-0" />
      <span className="flex-1 truncate">{name}</span>
      <RowButton
        title={t('myFiles.download')}
        shown={selected}
        disabled={busy}
        onClick={onDownload}>
        <PiDownloadSimple />
      </RowButton>
      <RowButton
        title={t('myFiles.delete')}
        shown={selected}
        disabled={busy}
        onClick={onDelete}>
        <PiTrash />
      </RowButton>
    </div>
  );
};
