import React, { Fragment, useRef, useState } from 'react';
import { Menu, Transition } from '@headlessui/react';
import { useTranslation } from 'react-i18next';
import {
  PiDesktop,
  PiFolderOpen,
  PiPaperclip,
  PiSpinnerGap,
} from 'react-icons/pi';
import { MyFile } from 'generative-ai-use-cases';
import useFileApi from '../hooks/useFileApi';
import { fetchAsFile, saveFromUrl } from '../utils/myFiles';
import MyFilesDialog from './MyFilesDialog';
import Tooltip from './Tooltip';

type Props = {
  accept?: string[];
  uploading: boolean;
  hasFiles: boolean;
  onFiles: (files: File[]) => void;
};

/**
 * The attach button: a file from the computer, or one from My Files (earlier
 * attachments and files agents made). A file from My Files is fetched and
 * attached as if it were chosen on the computer.
 */
const AttachFileMenu: React.FC<Props> = (props) => {
  const { t } = useTranslation();
  const api = useFileApi();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data, error: listError, isLoading } = api.listMyFiles(isOpen);

  const open = () => {
    setError(null);
    setIsOpen(true);
  };

  const attach = async (files: MyFile[]) => {
    setAttaching(true);
    setError(null);
    try {
      const fetched = await Promise.all(
        files.map(async (f) =>
          fetchAsFile(await api.getFileDownloadSignedUrl(f.uri), f.name)
        )
      );
      props.onFiles(fetched);
      setIsOpen(false);
    } catch (e) {
      console.error(e);
      setError(t('my_files.attach_error'));
    } finally {
      setAttaching(false);
    }
  };

  const download = async (file: MyFile) => {
    try {
      await saveFromUrl(
        await api.getFileDownloadSignedUrl(file.uri),
        file.name
      );
    } catch (e) {
      console.error(e);
      setError(t('my_files.download_error'));
    }
  };

  const itemClass = (active: boolean) =>
    `${active ? 'bg-gray-100' : ''} flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-gray-700`;

  return (
    <>
      <input
        ref={inputRef}
        hidden
        type="file"
        accept={props.accept?.join(',')}
        multiple
        value={[]}
        onChange={(e) => {
          if (e.target.files) props.onFiles(Array.from(e.target.files));
        }}
      />
      <Menu as="div" className="relative">
        {({ open: menuOpen }) => (
          <>
            <Tooltip
              message={t('inputs.attachment')}
              position="center"
              topPosition="-top-16"
              // The tooltip would cover the open menu
              className={menuOpen ? '[&>div:first-child]:hidden' : ''}
              nowrap>
              <Menu.Button
                aria-label={t('inputs.attachment')}
                disabled={props.uploading}
                className={`${props.uploading ? 'bg-gray-300' : 'cursor-pointer bg-white'} ${props.hasFiles ? 'text-aws-smile border-aws-smile' : 'border-gray-400 text-gray-400'} flex items-center justify-center rounded-xl border p-2 align-bottom text-xl`}>
                {props.uploading ? (
                  <PiSpinnerGap className="animate-spin" />
                ) : (
                  <PiPaperclip />
                )}
              </Menu.Button>
            </Tooltip>
            <Transition
              as={Fragment}
              enter="transition ease-out duration-100"
              enterFrom="opacity-0 scale-95"
              enterTo="opacity-100 scale-100">
              <Menu.Items className="absolute bottom-12 left-0 z-20 w-52 rounded-xl border bg-white p-1 shadow-lg focus:outline-none">
                <Menu.Item>
                  {({ active }) => (
                    <button
                      type="button"
                      className={itemClass(active)}
                      onClick={() => inputRef.current?.click()}>
                      <PiDesktop className="text-lg" />
                      {t('my_files.from_computer')}
                    </button>
                  )}
                </Menu.Item>
                <Menu.Item>
                  {({ active }) => (
                    <button
                      type="button"
                      className={itemClass(active)}
                      onClick={open}>
                      <PiFolderOpen className="text-lg" />
                      {t('my_files.from_my_files')}
                    </button>
                  )}
                </Menu.Item>
              </Menu.Items>
            </Transition>
          </>
        )}
      </Menu>
      <MyFilesDialog
        isOpen={isOpen}
        files={data?.files ?? []}
        loading={isLoading}
        error={!!listError}
        truncated={data?.truncated}
        attaching={attaching}
        actionError={error}
        accept={props.accept}
        onAttach={attach}
        onDownload={download}
        onClose={() => setIsOpen(false)}
      />
    </>
  );
};

export default AttachFileMenu;
