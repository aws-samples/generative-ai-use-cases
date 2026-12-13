import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  PiDownloadSimple,
  PiFile,
  PiFileImage,
  PiFilePdf,
  PiFileText,
  PiMagnifyingGlass,
  PiMicrosoftExcelLogo,
  PiMicrosoftWordLogo,
  PiRobot,
  PiPaperclip,
} from 'react-icons/pi';
import { MyFile } from 'generative-ai-use-cases';
import ModalDialog from './ModalDialog';
import Button from './Button';

type KindFilter = 'all' | MyFile['kind'];

type Props = {
  isOpen: boolean;
  files: MyFile[];
  loading?: boolean;
  // The list could not be loaded
  error?: boolean;
  // There were more files than the list shows
  truncated?: boolean;
  // The chosen files are being fetched to attach them
  attaching?: boolean;
  // Attaching or downloading failed
  actionError?: string | null;
  // Extensions the current screen and model accept, as in the file input
  accept?: string[];
  onAttach: (files: MyFile[]) => void | Promise<void>;
  onDownload: (file: MyFile) => void;
  onClose: () => void;
};

// A file from My Files is fetched into the browser and uploaded again. Past
// this size (videos can be up to 1 GB) that is slow and heavy, so such a file
// is attached from the computer instead.
const MAX_ATTACH_MB = 100;
const MAX_ATTACH_BYTES = MAX_ATTACH_MB * 1024 * 1024;

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

const FileIcon: React.FC<{ name: string }> = ({ name }) => {
  const ext = extensionOf(name);
  const className = 'size-5 shrink-0';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext))
    return <PiFileImage className={`${className} text-purple-600`} />;
  if (ext === '.pdf')
    return <PiFilePdf className={`${className} text-red-600`} />;
  if (['.xlsx', '.xls', '.csv'].includes(ext))
    return <PiMicrosoftExcelLogo className={`${className} text-green-700`} />;
  if (['.docx', '.doc'].includes(ext))
    return <PiMicrosoftWordLogo className={`${className} text-blue-700`} />;
  if (['.txt', '.md', '.html', '.json'].includes(ext))
    return <PiFileText className={`${className} text-gray-600`} />;
  return <PiFile className={`${className} text-gray-600`} />;
};

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

const formatDate = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const MyFilesDialog: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    if (props.isOpen) {
      setQuery('');
      setKind('all');
      setSelected([]);
    }
  }, [props.isOpen]);

  // Why a file cannot be attached here, or null when it can
  const refusal = (file: MyFile): string | null => {
    if (props.accept && !props.accept.includes(extensionOf(file.name))) {
      return t('my_files.not_accepted');
    }
    if (file.size > MAX_ATTACH_BYTES) {
      return t('my_files.too_large', { max: MAX_ATTACH_MB });
    }
    return null;
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...props.files]
      .filter((f) => kind === 'all' || f.kind === kind)
      .filter((f) => q === '' || f.name.toLowerCase().includes(q))
      .sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  }, [props.files, query, kind]);

  const toggle = (file: MyFile) =>
    setSelected((s) =>
      s.includes(file.uri) ? s.filter((k) => k !== file.uri) : [...s, file.uri]
    );

  const kinds: { value: KindFilter; label: string }[] = [
    { value: 'all', label: t('my_files.kind_all') },
    { value: 'attachment', label: t('my_files.kind_attachment') },
    { value: 'agentOutput', label: t('my_files.kind_agent_output') },
  ];

  return (
    <ModalDialog
      isOpen={props.isOpen}
      title={t('my_files.title')}
      onClose={props.onClose}
      className="[&_.max-w-2xl]:max-w-3xl">
      <p className="text-aws-font-color/70 mb-3 text-sm">
        {t('my_files.description')}
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1">
          <PiMagnifyingGlass className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('my_files.search_placeholder')}
            aria-label={t('my_files.search_placeholder')}
            className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm"
          />
        </label>
        <div
          role="radiogroup"
          aria-label={t('my_files.kind')}
          className="flex rounded-lg border border-gray-300 p-0.5 text-sm">
          {kinds.map((k) => (
            <button
              key={k.value}
              type="button"
              role="radio"
              aria-checked={kind === k.value}
              onClick={() => setKind(k.value)}
              className={`rounded-md px-3 py-1.5 ${kind === k.value ? 'bg-aws-squid-ink text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
              {k.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-[50vh] min-h-48 overflow-y-auto rounded-lg border border-gray-200">
        {props.loading ? (
          <p className="p-6 text-center text-sm text-gray-500">
            {t('my_files.loading')}
          </p>
        ) : props.error ? (
          <p className="p-6 text-center text-sm text-red-500">
            {t('my_files.load_error')}
          </p>
        ) : shown.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-500">
            {props.files.length === 0
              ? t('my_files.empty')
              : t('my_files.no_match')}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {shown.map((file) => {
              const reason = refusal(file);
              const accepted = reason === null;
              const checked = selected.includes(file.uri);
              return (
                <li
                  key={file.uri}
                  className={`flex items-center gap-3 px-3 py-2 ${accepted ? 'hover:bg-gray-50' : 'bg-gray-50'}`}>
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={checked}
                    disabled={!accepted}
                    onChange={() => toggle(file)}
                    aria-label={file.name}
                  />
                  <div
                    className={`flex min-w-0 flex-1 items-center gap-3 ${accepted ? '' : 'opacity-50'}`}>
                    <FileIcon name={file.name} />
                    <div className="min-w-0 flex-1">
                      <div className="text-aws-font-color truncate text-sm">
                        {file.name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
                        <span className="inline-flex items-center gap-1">
                          {file.kind === 'attachment' ? (
                            <PiPaperclip />
                          ) : (
                            <PiRobot />
                          )}
                          {file.kind === 'attachment'
                            ? t('my_files.kind_attachment')
                            : t('my_files.kind_agent_output')}
                        </span>
                        <span>{formatDate(file.lastModified)}</span>
                        <span>{formatSize(file.size)}</span>
                      </div>
                      {reason && (
                        <div className="text-xs text-gray-600">{reason}</div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => props.onDownload(file)}
                    title={t('my_files.download')}
                    aria-label={t('my_files.download_file', {
                      name: file.name,
                    })}
                    className="rounded-lg p-2 text-gray-500 hover:bg-gray-100">
                    <PiDownloadSimple />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {props.actionError && (
        <p role="alert" className="mt-2 text-sm text-red-500">
          {props.actionError}
        </p>
      )}
      {props.truncated && (
        <p className="mt-2 text-xs text-gray-500">
          {t('my_files.truncated', { max: props.files.length })}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-gray-600">
          {/* How many a message takes is checked once the files are
              attached, as for files from the computer */}
          {t('my_files.selected', { count: selected.length })}
        </span>
        <div className="ml-auto flex gap-2">
          <Button outlined onClick={props.onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={selected.length === 0 || props.attaching}
            loading={props.attaching}
            onClick={() =>
              props.onAttach(
                props.files.filter((f) => selected.includes(f.uri))
              )
            }>
            {t('my_files.attach')}
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
};

export default MyFilesDialog;
