import React, { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PiFolderPlus, PiSpinnerGap, PiUploadSimple } from 'react-icons/pi';
import useMyFiles from '../hooks/useMyFiles';
import useFileDrop from '../hooks/useFileDrop';
import {
  MyFileTreeNode,
  buildMyFileTree,
  formatMyFileLimit,
} from '../utils/myFileTree';
import { MyFileRow, MyFolderRow } from './MyFileTreeRows';

const ICON_BUTTON =
  'rounded p-1 text-white hover:bg-white/20 disabled:opacity-30';

// The server sends the limit an upload went over, set per deployment
type TreeError =
  | { reason: 'failed' }
  | { reason: 'fileTooLarge' | 'quotaExceeded'; limit: number };

const toTreeError = (e: unknown): TreeError => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data = (e as any)?.response?.data;
  return (data?.reason === 'fileTooLarge' ||
    data?.reason === 'quotaExceeded') &&
    typeof data.limit === 'number'
    ? { reason: data.reason, limit: data.limit }
    : { reason: 'failed' };
};

/** The user's files as a folder tree, for the side menu. */
const MyFileTree: React.FC = () => {
  const { t } = useTranslation();
  const {
    files,
    isLoading,
    upload,
    download,
    remove,
    createFolder,
    removeFolder,
  } = useMyFiles();
  const tree = useMemo(() => buildMyFileTree(files), [files]);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const openFolders = (...paths: string[]) =>
    setOpen((prev) => new Set([...prev, ...paths.filter(Boolean)]));

  // The clicked folder or file ('' is the top). New folders and uploads go
  // into the selected folder, or into the folder of the selected file.
  const [selection, setSelection] = useState({ path: '', isFile: false });
  const select = (path: string, isFile = false) =>
    setSelection({ path, isFile });
  const isSelected = (path: string, isFile: boolean) =>
    selection.path === path && selection.isFile === isFile;
  const selected = selection.isFile
    ? selection.path.slice(0, Math.max(selection.path.lastIndexOf('/'), 0))
    : selection.path;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<TreeError | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(toTreeError(e));
    } finally {
      setBusy(false);
    }
  };

  // Uploading a file with the same path replaces it, so ask first
  const uploadInto = (chosen: File[], folder: string) =>
    run(async () => {
      const existing = new Set(files.map((f) => f.name));
      const replaced = chosen
        .map((f) => (folder ? `${folder}/${f.name}` : f.name))
        .filter((path) => existing.has(path));
      if (
        replaced.length > 0 &&
        !window.confirm(
          t('myFiles.replace_confirm', { names: replaced.join('\n') })
        )
      ) {
        return;
      }
      await upload(chosen, folder);
      openFolders(folder);
    });

  // Files dropped from the computer go into the folder under the pointer
  const { dropTarget, dropProps } = useFileDrop(uploadInto);
  const inputRef = useRef<HTMLInputElement>(null);

  const toggle = (path: string) => {
    select(path);
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  };

  const onNewFolder = () => {
    const name = window.prompt(t('myFiles.new_folder_prompt'));
    if (!name) return;
    const path = selected ? `${selected}/${name}` : name;
    run(async () => {
      await createFolder(path);
      openFolders(selected, path);
    });
  };

  const renderNodes = (
    nodes: MyFileTreeNode[],
    depth: number
  ): React.ReactNode =>
    nodes.map((node) =>
      node.kind === 'folder' ? (
        <React.Fragment key={node.path}>
          <MyFolderRow
            name={node.name}
            depth={depth}
            selected={isSelected(node.path, false)}
            busy={busy}
            open={open.has(node.path)}
            dropTarget={dropTarget === node.path}
            dropProps={dropProps(node.path)}
            onToggle={() => toggle(node.path)}
            onDelete={() => {
              if (
                window.confirm(
                  t('myFiles.delete_folder_confirm', { name: node.path })
                )
              ) {
                run(async () => {
                  await removeFolder(node.path);
                  select('');
                });
              }
            }}
          />
          {open.has(node.path) && renderNodes(node.children, depth + 1)}
        </React.Fragment>
      ) : (
        <MyFileRow
          key={node.path}
          name={node.name}
          depth={depth}
          selected={isSelected(node.path, true)}
          busy={busy}
          onSelect={() => select(node.path, true)}
          onDownload={() => run(() => download(node.file))}
          onDelete={() => {
            if (
              window.confirm(t('myFiles.delete_confirm', { name: node.path }))
            ) {
              run(() => remove(node.file));
            }
          }}
        />
      )
    );

  return (
    <div
      className={`min-h-24 rounded text-sm text-white ${
        dropTarget === '' ? 'ring-1 ring-white' : ''
      }`}
      title={t('myFiles.drop_hint')}
      {...dropProps('')}>
      <div className="mb-1 flex items-center gap-1">
        <span
          className={`flex-1 cursor-pointer truncate text-xs text-gray-400 ${
            selected === '' ? 'underline' : ''
          }`}
          title={t('myFiles.select_top')}
          onClick={() => select('')}>
          {selected ? `/${selected}` : '/'}
        </span>
        {busy && <PiSpinnerGap className="animate-spin" />}
        <button
          className={ICON_BUTTON}
          title={t('myFiles.upload')}
          disabled={busy}
          onClick={() => inputRef.current?.click()}>
          <PiUploadSimple />
        </button>
        <button
          className={ICON_BUTTON}
          title={t('myFiles.new_folder')}
          disabled={busy}
          onClick={onNewFolder}>
          <PiFolderPlus />
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const chosen = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (chosen.length > 0) uploadInto(chosen, selected);
          }}
        />
      </div>
      {error && (
        <p className="mb-1 text-xs text-red-300">
          {error.reason === 'failed'
            ? t('myFiles.error')
            : t(`myFiles.error_${error.reason}`, {
                limit: formatMyFileLimit(error.limit),
              })}
        </p>
      )}
      {isLoading ? (
        <PiSpinnerGap className="mx-auto my-2 animate-spin" />
      ) : tree.length === 0 ? (
        <p className="px-1 py-2 text-xs text-gray-400">{t('myFiles.empty')}</p>
      ) : (
        renderNodes(tree, 0)
      )}
    </div>
  );
};

export default MyFileTree;
