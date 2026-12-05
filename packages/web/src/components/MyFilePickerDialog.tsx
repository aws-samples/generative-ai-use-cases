import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PiFile, PiSpinnerGap } from 'react-icons/pi';
import ModalDialog from './ModalDialog';
import Button from './Button';
import useMyFiles from '../hooks/useMyFiles';
import { isFolderMarker } from '../utils/myFileTree';

type Props = {
  onClose: () => void;
  /** Extensions the chat accepts, such as `.pdf`; others cannot be chosen */
  accept: string[];
  onPick: (files: File[]) => void;
};

const extension = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

/** Choose files from My Files to attach to the chat. */
const MyFilePickerDialog: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const { files, isLoading, toFile } = useMyFiles();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const accepted = useMemo(
    () =>
      new Set(
        props.accept.map((a) => (a.startsWith('.') ? a : `.${a}`).toLowerCase())
      ),
    [props.accept]
  );
  // Sorted by path, so the files of a folder are listed together
  const listed = useMemo(
    () =>
      files
        .filter((f) => !isFolderMarker(f))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [files]
  );

  const attach = async () => {
    setBusy(true);
    setError(false);
    try {
      const picked = listed.filter((f) => chosen.has(f.name));
      props.onPick(await Promise.all(picked.map(toFile)));
      props.onClose();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog isOpen title={t('myFiles.pick_title')} onClose={props.onClose}>
      {isLoading ? (
        <PiSpinnerGap className="mx-auto my-4 animate-spin text-2xl" />
      ) : listed.length === 0 ? (
        <p className="py-4 text-sm text-gray-500">{t('myFiles.empty')}</p>
      ) : (
        <div className="max-h-80 overflow-y-auto">
          {listed.map((file) => {
            const ok = accepted.has(extension(file.name));
            return (
              <label
                key={file.name}
                className={`flex items-center gap-2 rounded px-1 py-1 text-sm ${
                  ok ? 'cursor-pointer hover:bg-gray-100' : 'text-gray-400'
                }`}
                title={ok ? undefined : t('myFiles.pick_not_supported')}>
                <input
                  type="checkbox"
                  disabled={!ok}
                  checked={chosen.has(file.name)}
                  onChange={(e) =>
                    setChosen((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) {
                        next.add(file.name);
                      } else {
                        next.delete(file.name);
                      }
                      return next;
                    })
                  }
                />
                <PiFile className="shrink-0" />
                <span className="break-all">{file.name}</span>
              </label>
            );
          })}
        </div>
      )}
      {error && (
        <p className="mt-2 text-sm text-red-500">{t('myFiles.error')}</p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button outlined onClick={props.onClose}>
          {t('common.cancel')}
        </Button>
        <Button onClick={attach} disabled={chosen.size === 0} loading={busy}>
          {t('myFiles.pick_attach')}
        </Button>
      </div>
    </ModalDialog>
  );
};

export default MyFilePickerDialog;
